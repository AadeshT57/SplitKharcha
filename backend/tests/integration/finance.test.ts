import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { computeNetBalances } from '../../src/modules/finance/balances.js';
import { netBalancesForGroup } from '../../src/modules/finance/balances.repository.js';
import { type TestCustomer, createCustomer, createGroup, equalExpense, lastEmailTo, resetDatabase } from '../helpers.js';

afterAll(() => prisma.$disconnect());

let asha: TestCustomer;
let rohan: TestCustomer;
let meera: TestCustomer;
let kabir: TestCustomer;
let groupId: string;
let base: string;

beforeEach(async () => {
  await resetDatabase();
  asha = await createCustomer('Asha');
  rohan = await createCustomer('Rohan');
  meera = await createCustomer('Meera');
  kabir = await createCustomer('Kabir');
  groupId = await createGroup(asha, 'Goa', [rohan, meera, kabir]);
  base = `/api/v1/groups/${groupId}`;
});

const ids = () => [asha.id, rohan.id, meera.id, kabir.id];
const balanceOf = (body: { balances: Array<{ userId: string; netPaise: number }> }, id: string) =>
  body.balances.find((b) => b.userId === id)?.netPaise;

describe('expenses and balances', () => {
  it('computes the Goa example and suggests the simplest settlement', async () => {
    await asha.client.post(`${base}/expenses`, equalExpense(asha.id, ids(), 200000, 'Dinner')).expect(201);
    await rohan.client.post(`${base}/expenses`, equalExpense(rohan.id, ids(), 120000, 'Taxi')).expect(201);
    await meera.client.post(`${base}/expenses`, equalExpense(meera.id, ids(), 80000, 'Groceries')).expect(201);

    const res = await kabir.client.get(`${base}/balances`).expect(200);
    expect(balanceOf(res.body, asha.id)).toBe(100000);
    expect(balanceOf(res.body, rohan.id)).toBe(20000);
    expect(balanceOf(res.body, meera.id)).toBe(-20000);
    expect(balanceOf(res.body, kabir.id)).toBe(-100000);
    expect(res.body.suggestedTransfers).toHaveLength(2);
    expect(res.body.balances.reduce((a: number, b: { netPaise: number }) => a + b.netPaise, 0)).toBe(0);
  });

  it('supports exact and percentage splits', async () => {
    const exact = await asha.client.post(`${base}/expenses`, {
      description: 'Scuba',
      amountPaise: 90000,
      paidById: kabir.id,
      expenseDate: '2026-09-10',
      split: { type: 'EXACT', shares: [{ userId: kabir.id, amountPaise: 45000 }, { userId: rohan.id, amountPaise: 45000 }] },
    });
    expect(exact.status).toBe(201);
    expect(exact.body.expense.splitType).toBe('EXACT');

    const pct = await asha.client.post(`${base}/expenses`, {
      description: 'Villa',
      amountPaise: 100,
      paidById: asha.id,
      expenseDate: '2026-09-10',
      split: { type: 'PERCENTAGE', shares: [{ userId: asha.id, basisPoints: 3333 }, { userId: rohan.id, basisPoints: 3333 }, { userId: meera.id, basisPoints: 3334 }] },
    });
    expect(pct.status).toBe(201);
    expect(pct.body.expense.splits.reduce((a: number, s: { sharePaise: number }) => a + s.sharePaise, 0)).toBe(100);
  });

  it('rejects splits that do not add up', async () => {
    const res = await asha.client.post(`${base}/expenses`, {
      description: 'Bad',
      amountPaise: 1000,
      paidById: asha.id,
      expenseDate: '2026-09-10',
      split: { type: 'EXACT', shares: [{ userId: asha.id, amountPaise: 400 }, { userId: rohan.id, amountPaise: 500 }] },
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('SPLIT_TOTAL_MISMATCH');
  });

  it('rejects floating-point and negative amounts', async () => {
    for (const amountPaise of [100.5, -100, 0]) {
      const res = await asha.client.post(`${base}/expenses`, equalExpense(asha.id, ids(), amountPaise));
      expect(res.status, String(amountPaise)).toBe(400);
    }
  });

  it('the database itself refuses splits that do not match the expense total', async () => {
    const created = await asha.client.post(`${base}/expenses`, equalExpense(asha.id, [asha.id, rohan.id], 1000)).expect(201);
    await expect(
      prisma.expenseSplit.update({
        where: { expenseId_userId: { expenseId: created.body.expense.id, userId: rohan.id } },
        data: { sharePaise: 1 },
      }),
    ).rejects.toThrow(/does not match amount/);
  });

  it('editing an expense recalculates balances', async () => {
    const created = await asha.client.post(`${base}/expenses`, equalExpense(asha.id, [asha.id, rohan.id], 10000)).expect(201);
    const expenseId = created.body.expense.id;
    await asha.client.put(`${base}/expenses/${expenseId}`, equalExpense(rohan.id, [asha.id, rohan.id], 30000)).expect(200);
    const res = await asha.client.get(`${base}/balances`);
    expect(balanceOf(res.body, asha.id)).toBe(-15000);
    expect(balanceOf(res.body, rohan.id)).toBe(15000);
  });

  it('deleting an expense recalculates balances', async () => {
    const created = await asha.client.post(`${base}/expenses`, equalExpense(asha.id, ids(), 4000)).expect(201);
    await asha.client.delete(`${base}/expenses/${created.body.expense.id}`).expect(204);
    const res = await asha.client.get(`${base}/balances`);
    expect(res.body.balances.every((b: { netPaise: number }) => b.netPaise === 0)).toBe(true);
    expect(await prisma.expenseSplit.count()).toBe(0);
  });

  it('only the creator or an owner can edit or delete an expense', async () => {
    const created = await rohan.client.post(`${base}/expenses`, equalExpense(rohan.id, ids(), 4000)).expect(201);
    const expenseId = created.body.expense.id;
    await meera.client.put(`${base}/expenses/${expenseId}`, equalExpense(meera.id, ids(), 1)).expect(403);
    await meera.client.delete(`${base}/expenses/${expenseId}`).expect(403);
    expect((await meera.client.get(`${base}/expenses/${expenseId}`)).body.expense.canEdit).toBe(false);
    await asha.client.put(`${base}/expenses/${expenseId}`, equalExpense(rohan.id, ids(), 8000)).expect(200); // owner
    await rohan.client.delete(`${base}/expenses/${expenseId}`).expect(204); // creator
  });

  it('idempotency keys prevent duplicate expenses on retry', async () => {
    const body = equalExpense(asha.id, ids(), 5000);
    const first = await asha.client.post(`${base}/expenses`, body).set('Idempotency-Key', 'retry-key-0001');
    const second = await asha.client.post(`${base}/expenses`, body).set('Idempotency-Key', 'retry-key-0001');
    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body.expense.id).toBe(first.body.expense.id);
    expect(await prisma.expense.count({ where: { groupId } })).toBe(1);
  });

  it('concurrent retries with one idempotency key create a single expense', async () => {
    const body = equalExpense(asha.id, ids(), 5000);
    const results = await Promise.all(
      Array.from({ length: 4 }, () => asha.client.post(`${base}/expenses`, body).set('Idempotency-Key', 'concurrent-key-01')),
    );
    expect(results.every((r) => r.status === 200 || r.status === 201)).toBe(true);
    expect(new Set(results.map((r) => r.body.expense.id)).size).toBe(1);
    expect(await prisma.expense.count({ where: { groupId } })).toBe(1);
  });

  it('SQL aggregation matches the pure balance function', async () => {
    let seed = 99;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const people = [asha, rohan, meera, kabir];
    for (let i = 0; i < 15; i += 1) {
      const payer = people[Math.floor(rand() * 4)]!;
      const participants = people.filter(() => rand() > 0.3).map((p) => p.id);
      await payer.client
        .post(`${base}/expenses`, equalExpense(payer.id, participants.length ? participants : [payer.id], 1 + Math.floor(rand() * 99999)))
        .expect(201);
    }
    const ack = { acknowledgeWarnings: true };
    await asha.client.post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1234, settledOn: '2026-09-20', ...ack }).expect(201);
    // Awaiting confirmation, so it must not count.
    await meera.client.post(`${base}/settlements`, { fromUserId: meera.id, toUserId: kabir.id, amountPaise: 777, settledOn: '2026-09-21', ...ack }).expect(201);

    const expenses = await prisma.expense.findMany({ where: { groupId }, include: { splits: true } });
    const settlements = await prisma.settlement.findMany({ where: { groupId, status: 'CONFIRMED' } });
    expect(settlements).toHaveLength(1);
    const pure = computeNetBalances(ids(), expenses, settlements);
    const sql = await netBalancesForGroup(groupId);
    for (const id of ids()) expect(sql.get(id) ?? 0).toBe(pure.get(id));
  });
});

describe('search and filters', () => {
  beforeEach(async () => {
    await asha.client.post(`${base}/expenses`, { ...equalExpense(asha.id, ids(), 200000, 'Dinner at beach shack'), expenseDate: '2026-09-01' });
    await rohan.client.post(`${base}/expenses`, { ...equalExpense(rohan.id, ids(), 120000, 'Taxi to airport'), category: 'TRAVEL', expenseDate: '2026-09-05' });
    await meera.client.post(`${base}/expenses`, { ...equalExpense(meera.id, [meera.id, asha.id], 80000, 'Groceries'), category: 'GROCERIES', expenseDate: '2026-09-10' });
  });

  it('filters by text, category, payer, participant, date and amount', async () => {
    const get = async (qs: string) => (await kabir.client.get(`${base}/expenses?${qs}`)).body;
    expect((await get('q=TAXI')).expenses.map((e: { description: string }) => e.description)).toEqual(['Taxi to airport']);
    expect((await get('category=GROCERIES')).pagination.total).toBe(1);
    expect((await get(`paidById=${asha.id}`)).pagination.total).toBe(1);
    expect((await get(`participantId=${kabir.id}`)).pagination.total).toBe(2);
    expect((await get('from=2026-09-04&to=2026-09-30')).pagination.total).toBe(2);
    expect((await get('minAmountPaise=100000')).filteredTotalPaise).toBe(320000);
    expect((await get('sort=amount_asc')).expenses[0].amountPaise).toBe(80000);
    expect((await get('pageSize=1&page=2')).expenses).toHaveLength(1);
  });

  it('rejects invalid filters', async () => {
    await kabir.client.get(`${base}/expenses?from=not-a-date`).expect(400);
    await kabir.client.get(`${base}/expenses?pageSize=1000`).expect(400);
  });
});

describe('settlements', () => {
  beforeEach(async () => {
    await asha.client.post(`${base}/expenses`, equalExpense(asha.id, ids(), 4000)).expect(201);
  });

  it('a repayment recorded by the recipient counts immediately', async () => {
    const res = await asha.client
      .post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15' })
      .expect(201);
    expect(res.body.settlement.status).toBe('CONFIRMED');
    const balances = await asha.client.get(`${base}/balances`);
    expect(balanceOf(balances.body, rohan.id)).toBe(0);
    expect(balanceOf(balances.body, asha.id)).toBe(2000);
  });

  it('a repayment recorded by the payer waits for the recipient to confirm', async () => {
    const res = await rohan.client
      .post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15', reference: '412345678901' })
      .expect(201);
    const id = res.body.settlement.id as string;
    expect(res.body.settlement).toMatchObject({ status: 'PENDING', reference: '412345678901', canRespond: false });
    expect(balanceOf((await asha.client.get(`${base}/balances`)).body, rohan.id)).toBe(-1000);
    await vi.waitFor(() => expect(lastEmailTo(asha.email).text).toContain('412345678901'));

    const list = await asha.client.get(`${base}/settlements`).expect(200);
    expect(list.body.awaitingYou).toBe(1);
    expect(list.body.settlements[0].canRespond).toBe(true);

    // Neither the payer nor a bystander can confirm on the recipient's behalf.
    await rohan.client.post(`${base}/settlements/${id}/confirm`).expect(403);
    await meera.client.post(`${base}/settlements/${id}/confirm`).expect(403);

    const confirmed = await asha.client.post(`${base}/settlements/${id}/confirm`).expect(200);
    expect(confirmed.body.settlement).toMatchObject({ status: 'CONFIRMED', respondedBy: { id: asha.id } });
    expect(balanceOf((await asha.client.get(`${base}/balances`)).body, rohan.id)).toBe(0);

    const again = await asha.client.post(`${base}/settlements/${id}/confirm`);
    expect(again.status).toBe(409);
    expect(again.body.error.code).toBe('ALREADY_RESPONDED');
  });

  it('a rejected repayment never changes balances and the payer is told', async () => {
    const res = await rohan.client.post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15' });
    const id = res.body.settlement.id as string;
    const rejected = await asha.client.post(`${base}/settlements/${id}/reject`, { reason: 'Not in my account yet' }).expect(200);
    expect(rejected.body.settlement).toMatchObject({ status: 'REJECTED', rejectReason: 'Not in my account yet' });
    expect(balanceOf((await asha.client.get(`${base}/balances`)).body, rohan.id)).toBe(-1000);
    await vi.waitFor(() => expect(lastEmailTo(rohan.email).text).toContain('Not in my account yet'));
    await asha.client.post(`${base}/settlements/${id}/confirm`).expect(409);
  });

  it('validates the transaction reference', async () => {
    const body = { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15' };
    await rohan.client.post(`${base}/settlements`, { ...body, reference: '<script>' }).expect(400);
    await rohan.client.post(`${base}/settlements`, { ...body, reference: 'x'.repeat(36) }).expect(400);
    const blank = await rohan.client.post(`${base}/settlements`, { ...body, reference: '' }).expect(201);
    expect(blank.body.settlement.reference).toBeNull();
  });

  it('a member with a repayment awaiting confirmation cannot be removed', async () => {
    await asha.client.post(`${base}/settlements`, { fromUserId: kabir.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15' }).expect(201);
    await kabir.client
      .post(`${base}/settlements`, { fromUserId: kabir.id, toUserId: meera.id, amountPaise: 10, settledOn: '2026-09-15', acknowledgeWarnings: true })
      .expect(201);
    const res = await asha.client.delete(`${base}/members/${kabir.id}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('PENDING_REPAYMENT');
  });

  it('records the payment method and checks the reference against it', async () => {
    const body = { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15' };
    const fieldError = async (extra: object) => {
      const res = await rohan.client.post(`${base}/settlements`, { ...body, ...extra }).expect(400);
      return res.body.error.details[0].path as string;
    };
    expect(await fieldError({ method: 'CASH', reference: '412345678901' })).toBe('reference');
    expect(await fieldError({ method: 'UPI', reference: 'ABC123' })).toBe('reference');
    expect(await fieldError({ method: 'BANK_TRANSFER', reference: 'AB' })).toBe('reference');
    expect(await fieldError({ method: 'CHEQUE' })).toBe('method');

    const cash = await rohan.client.post(`${base}/settlements`, { ...body, method: 'CASH', note: 'At dinner' }).expect(201);
    expect(cash.body.settlement).toMatchObject({ method: 'CASH', reference: null, status: 'PENDING' });
    await vi.waitFor(() => expect(lastEmailTo(asha.email).text).toContain('by cash'));
    expect((await rohan.client.post(`${base}/settlements`, body).expect(409)).body.error.code).toBe('REPAYMENT_NEEDS_REVIEW');
  });

  it('a transaction reference cannot be reused for another repayment between the same people', async () => {
    const body = { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 500, settledOn: '2026-09-15', method: 'UPI', reference: '412345678901' };
    await rohan.client.post(`${base}/settlements`, body).expect(201);
    const reused = await rohan.client.post(`${base}/settlements`, { ...body, acknowledgeWarnings: true }).expect(400);
    expect(reused.body.error.details[0].path).toBe('reference');
    // Once rejected, the reference is free again (for example after fixing a typo in the amount).
    const pending = await prisma.settlement.findFirstOrThrow({ where: { reference: '412345678901' } });
    await asha.client.post(`${base}/settlements/${pending.id}/reject`).expect(200);
    await rohan.client.post(`${base}/settlements`, body).expect(201);
  });

  it('warns before a duplicate or an overpayment, and records once acknowledged', async () => {
    const body = { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15', method: 'CASH' };
    await rohan.client.post(`${base}/settlements`, body).expect(201);

    // Asha records the same cash handover herself without noticing Rohan already did.
    const dup = await asha.client.post(`${base}/settlements`, body).expect(409);
    expect(dup.body.error.code).toBe('REPAYMENT_NEEDS_REVIEW');
    expect(dup.body.error.details.warnings.map((w: { code: string }) => w.code)).toEqual(['DUPLICATE_PENDING', 'OVERPAYMENT']);
    expect(dup.body.error.details.warnings[1].outstandingPaise).toBe(0);

    // Meera owes 1000; 1500 is more than that.
    const over = await meera.client.post(`${base}/settlements`, { ...body, fromUserId: meera.id, amountPaise: 1500 }).expect(409);
    expect(over.body.error.details.warnings).toEqual([{ code: 'OVERPAYMENT', outstandingPaise: 1000 }]);
    await meera.client.post(`${base}/settlements`, { ...body, fromUserId: meera.id, amountPaise: 1500, acknowledgeWarnings: true }).expect(201);
    expect(await prisma.settlement.count({ where: { groupId } })).toBe(2);
  });

  it('shows repayments awaiting confirmation on the balances screen without counting them', async () => {
    await rohan.client.post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 400, settledOn: '2026-09-15', method: 'CASH' });
    const res = await asha.client.get(`${base}/balances`).expect(200);
    expect(balanceOf(res.body, rohan.id)).toBe(-1000);
    expect(res.body.balances.find((b: { userId: string }) => b.userId === rohan.id)).toMatchObject({ pendingOutPaise: 400, pendingInPaise: 0 });
    expect(res.body.balances.find((b: { userId: string }) => b.userId === asha.id)).toMatchObject({ pendingInPaise: 400 });
    const transfer = res.body.suggestedTransfers.find((t: { fromUserId: string }) => t.fromUserId === rohan.id);
    expect(transfer).toMatchObject({ amountPaise: 1000, pendingPaise: 400, canRemind: false });
    expect(res.body.pendingRepayments).toEqual([
      { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 400, count: 1, fromName: 'Rohan', toName: 'Asha' },
    ]);

    // Asha can't nag Rohan to pay while his payment is waiting on her.
    const remind = await asha.client.post(`${base}/reminders`, { userId: rohan.id });
    expect(remind.body.error.code).toBe('REPAYMENT_AWAITING_YOU');
  });

  it('the payer can ask for confirmation once a day, but it is never confirmed automatically', async () => {
    const res = await rohan.client.post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15', method: 'CASH' });
    const id = res.body.settlement.id as string;
    expect(res.body.settlement.canAskToConfirm).toBe(true);
    // The recipient was just emailed, so the first nudge waits a day.
    expect((await rohan.client.post(`${base}/settlements/${id}/ask-to-confirm`).expect(429)).body.error.code).toBe('ASK_TO_CONFIRM_TOO_SOON');

    await prisma.settlement.update({ where: { id }, data: { createdAt: new Date(Date.now() - 25 * 3600_000) } });
    await asha.client.post(`${base}/settlements/${id}/ask-to-confirm`).expect(403);
    await meera.client.post(`${base}/settlements/${id}/ask-to-confirm`).expect(403);
    const nudged = await rohan.client.post(`${base}/settlements/${id}/ask-to-confirm`).expect(200);
    expect(nudged.body.settlement.status).toBe('PENDING');
    await vi.waitFor(() => expect(lastEmailTo(asha.email).subject).toMatch(/^Reminder: did Rohan pay you/));
    await rohan.client.post(`${base}/settlements/${id}/ask-to-confirm`).expect(429);

    await asha.client.post(`${base}/settlements/${id}/confirm`).expect(200);
    expect((await rohan.client.post(`${base}/settlements/${id}/ask-to-confirm`).expect(409)).body.error.code).toBe('ALREADY_RESPONDED');
  });

  it('a group cannot be archived while repayments await confirmation', async () => {
    const res = await rohan.client.post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15', method: 'CASH' });
    const blocked = await asha.client.post(`${base}/archive`).expect(400);
    expect(blocked.body.error.code).toBe('PENDING_REPAYMENT');
    await asha.client.post(`${base}/settlements/${res.body.settlement.id}/reject`).expect(200);
    await asha.client.post(`${base}/archive`).expect(204);
  });

  it('rejects paying yourself', async () => {
    const res = await asha.client.post(`${base}/settlements`, { fromUserId: asha.id, toUserId: asha.id, amountPaise: 100, settledOn: '2026-09-15' });
    expect(res.status).toBe(400);
  });

  it('members may only record repayments they are part of; owners may record any', async () => {
    const body = { fromUserId: kabir.id, toUserId: asha.id, amountPaise: 500, settledOn: '2026-09-15' };
    await meera.client.post(`${base}/settlements`, body).expect(403);
    await asha.client.post(`${base}/settlements`, body).expect(201);
  });

  it('a confirmed repayment can only be withdrawn by the payer', async () => {
    const st = await rohan.client.post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15' });
    await asha.client.post(`${base}/settlements/${st.body.settlement.id}/confirm`).expect(200);
    expect(balanceOf((await asha.client.get(`${base}/balances`)).body, rohan.id)).toBe(0);
    await meera.client.delete(`${base}/settlements/${st.body.settlement.id}`).expect(403);
    // Asha is both the recipient and the group owner; deleting would undo her own confirmation.
    const locked = await asha.client.delete(`${base}/settlements/${st.body.settlement.id}`).expect(403);
    expect(locked.body.error.code).toBe('CONFIRMED_REPAYMENT_LOCKED');
    expect((await asha.client.get(`${base}/settlements`)).body.settlements[0].canDelete).toBe(false);

    const own = await asha.client.post(`${base}/settlements`, { fromUserId: kabir.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15' });
    await asha.client.delete(`${base}/settlements/${own.body.settlement.id}`).expect(403);
    await kabir.client.delete(`${base}/settlements/${own.body.settlement.id}`).expect(204);

    await rohan.client.delete(`${base}/settlements/${st.body.settlement.id}`).expect(204);
    expect(balanceOf((await asha.client.get(`${base}/balances`)).body, rohan.id)).toBe(-1000);
  });

  it('idempotency keys prevent duplicate settlements', async () => {
    const body = { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15' };
    await rohan.client.post(`${base}/settlements`, body).set('Idempotency-Key', 'settle-key-001').expect(201);
    await rohan.client.post(`${base}/settlements`, body).set('Idempotency-Key', 'settle-key-001').expect(200);
    expect(await prisma.settlement.count()).toBe(1);
  });
});

describe('archived groups', () => {
  it('are read-only until restored', async () => {
    await asha.client.post(`${base}/archive`).expect(204);
    const res = await asha.client.post(`${base}/expenses`, equalExpense(asha.id, ids(), 100));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('GROUP_ARCHIVED');
    await rohan.client.post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1, settledOn: '2026-09-15' }).expect(403);
    await rohan.client.get(`${base}/expenses`).expect(200);

    expect((await asha.client.get('/api/v1/groups?status=archived')).body.groups).toHaveLength(1);
    await asha.client.post(`${base}/restore`).expect(204);
    await asha.client.post(`${base}/expenses`, equalExpense(asha.id, ids(), 100)).expect(201);
  });
});

describe('customer dashboard', () => {
  it('summarises balances across groups and monthly spending', async () => {
    const today = new Date().toISOString().slice(0, 10);
    await asha.client.post(`${base}/expenses`, { ...equalExpense(asha.id, ids(), 4000), expenseDate: today }).expect(201);
    const res = await rohan.client.get('/api/v1/dashboard').expect(200);
    expect(res.body.totals.youOwePaise).toBe(1000);
    expect(res.body.monthlySpending).toHaveLength(6);
    expect(res.body.monthlySpending.at(-1).yourSharePaise).toBe(1000);
    expect(res.body.recentExpenses[0].yourSharePaise).toBe(1000);
  });
});
