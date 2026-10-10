import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { computeNetBalances } from '../../src/modules/finance/balances.js';
import { netBalancesForGroup } from '../../src/modules/finance/balances.repository.js';
import { type TestCustomer, createCustomer, createGroup, equalExpense, resetDatabase } from '../helpers.js';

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
    await rohan.client.post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1234, settledOn: '2026-09-20' }).expect(201);

    const expenses = await prisma.expense.findMany({ where: { groupId }, include: { splits: true } });
    const settlements = await prisma.settlement.findMany({ where: { groupId } });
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

  it('records a repayment and updates balances', async () => {
    await rohan.client.post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15' }).expect(201);
    const res = await asha.client.get(`${base}/balances`);
    expect(balanceOf(res.body, rohan.id)).toBe(0);
    expect(balanceOf(res.body, asha.id)).toBe(2000);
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

  it('deleting a settlement restores the balance', async () => {
    const st = await rohan.client.post(`${base}/settlements`, { fromUserId: rohan.id, toUserId: asha.id, amountPaise: 1000, settledOn: '2026-09-15' });
    await meera.client.delete(`${base}/settlements/${st.body.settlement.id}`).expect(403);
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
