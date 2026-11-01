import { beforeEach, describe, expect, it } from 'vitest';
import { runSecurityAlerts } from '../../src/jobs/securityAlerts.js';
import { runWeeklySummaries } from '../../src/jobs/weeklySummary.js';
import { prisma } from '../../src/lib/prisma.js';
import { runRecurringExpenses } from '../../src/modules/recurring/recurring.service.js';
import { devOutbox } from '../../src/modules/email/email.service.js';
import { Client, PASSWORD, createAdmin, createCustomer, createGroup, equalExpense, resetDatabase } from '../helpers.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);

beforeEach(async () => {
  await resetDatabase();
});

async function trio() {
  const asha = await createCustomer('Asha Rao');
  const ben = await createCustomer('Ben Das');
  const chen = await createCustomer('Chen Li');
  const groupId = await createGroup(asha, 'Goa Trip', [ben, chen]);
  return { asha, ben, chen, groupId };
}

describe('multi-currency groups', () => {
  it('creates a USD group and converts a foreign-currency expense with a fixed rate', async () => {
    const asha = await createCustomer('Asha Rao');
    const ben = await createCustomer('Ben Das');
    const created = await asha.client.post('/api/v1/groups', { name: 'Tokyo', currency: 'JPY' });
    expect(created.status).toBe(201);
    expect(created.body.group.currency).toBe('JPY');
    const groupId = created.body.group.id as string;
    await asha.client.post(`/api/v1/groups/${groupId}/members`, { email: ben.email });

    const res = await asha.client.post(`/api/v1/groups/${groupId}/expenses`, {
      ...equalExpense(asha.id, [asha.id, ben.id], 0, 'Dinner'),
      amountPaise: undefined,
      foreign: { currency: 'USD', amountMinor: 2000, rate: '151.25' },
    });
    expect(res.status).toBe(201);
    // $20.00 × 151.25 = ¥3,025 (JPY has no minor unit).
    expect(res.body.expense.amountPaise).toBe(3025);
    expect(res.body.expense.foreign).toMatchObject({ currency: 'USD', amountMinor: 2000 });
    expect(res.body.expense.splits.map((s: { sharePaise: number }) => s.sharePaise).sort()).toEqual([1512, 1513]);
  });

  it('rejects exact splits on foreign expenses and locks the currency once money is recorded', async () => {
    const { asha, ben, groupId } = await trio();
    const exact = await asha.client.post(`/api/v1/groups/${groupId}/expenses`, {
      ...equalExpense(asha.id, [asha.id], 100),
      amountPaise: undefined,
      split: { type: 'EXACT', shares: [{ userId: asha.id, amountPaise: 100 }] },
      foreign: { currency: 'USD', amountMinor: 100, rate: '83' },
    });
    expect(exact.body.error.code).toBe('FOREIGN_SPLIT_UNSUPPORTED');

    expect((await asha.client.patch(`/api/v1/groups/${groupId}`, { currency: 'EUR' })).status).toBe(200);
    await asha.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(asha.id, [asha.id, ben.id], 1000));
    const locked = await asha.client.patch(`/api/v1/groups/${groupId}`, { currency: 'INR' });
    expect(locked.body.error.code).toBe('CURRENCY_LOCKED');
  });
});

describe('shares and itemised splits', () => {
  it('stores share counts and derives itemised totals', async () => {
    const { asha, ben, chen, groupId } = await trio();
    const shares = await asha.client.post(`/api/v1/groups/${groupId}/expenses`, {
      ...equalExpense(asha.id, [], 40000, 'Villa'),
      split: {
        type: 'SHARES',
        shares: [
          { userId: asha.id, shares: 2 },
          { userId: ben.id, shares: 1 },
          { userId: chen.id, shares: 1 },
        ],
      },
    });
    expect(shares.status).toBe(201);
    const byUser = Object.fromEntries(shares.body.expense.splits.map((s: { userId: string; sharePaise: number; shares: number }) => [s.userId, s]));
    expect(byUser[asha.id]).toMatchObject({ sharePaise: 20000, shares: 2 });

    const itemised = await asha.client.post(`/api/v1/groups/${groupId}/expenses`, {
      ...equalExpense(asha.id, [], 1, 'Dinner bill'),
      amountPaise: undefined,
      split: {
        type: 'ITEMIZED',
        items: [
          { name: 'Pizza', amountPaise: 60000, participantIds: [asha.id, ben.id, chen.id] },
          { name: 'Wine', amountPaise: 30000, participantIds: [ben.id] },
        ],
        taxTipPaise: 9000,
      },
    });
    expect(itemised.status).toBe(201);
    expect(itemised.body.expense.amountPaise).toBe(99000);
    expect(itemised.body.expense.items).toHaveLength(2);
    expect(itemised.body.expense.taxTipPaise).toBe(9000);
  });
});

describe('receipts and comments', () => {
  it('accepts real images, rejects disguised files and hides receipts from outsiders', async () => {
    const { asha, ben, groupId } = await trio();
    const outsider = await createCustomer('Eve Out');
    const expense = await asha.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(asha.id, [asha.id, ben.id], 1000));
    const base = `/api/v1/groups/${groupId}/expenses/${expense.body.expense.id}/attachments`;

    const fake = await asha.client.upload(base, 'image/png', Buffer.from('<script>alert(1)</script>'));
    expect(fake.status).toBe(400);
    expect((await asha.client.upload(base, 'image/jpeg', PNG)).status).toBe(400);

    const ok = await asha.client.upload(base, 'image/png', PNG, '../bill "1".png');
    expect(ok.status).toBe(201);
    expect(ok.body.attachment.fileName).toBe('bill 1.png');

    // Ben did not pay or add it, and is not an owner.
    expect((await ben.client.upload(base, 'image/png', PNG)).status).toBe(403);

    const file = await ben.client.get(`${base}/${ok.body.attachment.id}/file`);
    expect(file.status).toBe(200);
    expect(file.headers['content-security-policy']).toContain('sandbox');
    expect(file.headers['cache-control']).toContain('no-store');

    expect((await outsider.client.get(`${base}/${ok.body.attachment.id}/file`)).status).toBe(404);
  });

  it('lets members comment and only authors or owners delete comments', async () => {
    const { asha, ben, chen, groupId } = await trio();
    const expense = await asha.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(asha.id, [asha.id, ben.id], 1000));
    const base = `/api/v1/groups/${groupId}/expenses/${expense.body.expense.id}/comments`;

    const c = await ben.client.post(base, { body: 'Was this the dinner on Friday?' });
    expect(c.status).toBe(201);
    expect((await chen.client.delete(`${base}/${c.body.comment.id}`)).status).toBe(403);
    expect((await asha.client.delete(`${base}/${c.body.comment.id}`)).status).toBe(204);
    expect((await ben.client.post(base, { body: '' })).status).toBe(400);
  });
});

describe('activity feed', () => {
  it('shows group events without IP addresses or raw metadata', async () => {
    const { asha, ben, groupId } = await trio();
    await asha.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(asha.id, [asha.id, ben.id], 1000, 'Taxi'));
    const res = await ben.client.get(`/api/v1/groups/${groupId}/activity`);
    expect(res.status).toBe(200);
    const created = res.body.events.find((e: { action: string }) => e.action === 'EXPENSE_CREATED');
    expect(created.expense).toMatchObject({ description: 'Taxi', amountPaise: 1000 });
    expect(JSON.stringify(res.body)).not.toMatch(/ipAddress|metadata/);
  });
});

describe('recurring expenses', () => {
  it('back-fills due occurrences, never duplicates, and can be paused', async () => {
    const { asha, ben, groupId } = await trio();
    const start = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const res = await asha.client.post(`/api/v1/groups/${groupId}/recurring`, {
      description: 'Cleaning',
      amountPaise: 50000,
      paidById: asha.id,
      category: 'UTILITIES',
      split: { type: 'EQUAL', participantIds: [asha.id, ben.id] },
      frequency: 'WEEKLY',
      startDate: start,
    });
    expect(res.status).toBe(201);
    expect(res.body.generated).toBeGreaterThanOrEqual(2);
    const recurringId = res.body.recurring.id as string;

    const again = await runRecurringExpenses();
    expect(again.expensesCreated).toBe(0);
    const count = await prisma.expense.count({ where: { recurringExpenseId: recurringId } });
    expect(count).toBe(res.body.generated);

    // Ben can see but not manage Asha's series.
    expect((await ben.client.patch(`/api/v1/groups/${groupId}/recurring/${recurringId}`, { active: false })).status).toBe(403);
    const paused = await asha.client.patch(`/api/v1/groups/${groupId}/recurring/${recurringId}`, { active: false });
    expect(paused.body.recurring.active).toBe(false);
    expect((await asha.client.delete(`/api/v1/groups/${groupId}/recurring/${recurringId}`)).status).toBe(204);
    // Already-created expenses stay.
    expect(await prisma.expense.count({ where: { groupId } })).toBe(count);
  });

  it('pauses a series when a participant leaves the group', async () => {
    const { asha, ben, groupId } = await trio();
    const today = new Date().toISOString().slice(0, 10);
    const future = new Date(Date.now() + 40 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const res = await asha.client.post(`/api/v1/groups/${groupId}/recurring`, {
      description: 'Netflix',
      amountPaise: 64900,
      paidById: asha.id,
      split: { type: 'EQUAL', participantIds: [asha.id, ben.id] },
      frequency: 'MONTHLY',
      startDate: future,
    });
    expect(res.status).toBe(201);
    expect(res.body.generated).toBe(0);
    await prisma.groupMember.delete({ where: { groupId_userId: { groupId, userId: ben.id } } });
    await runRecurringExpenses({ today: future });
    const rule = await prisma.recurringExpense.findUniqueOrThrow({ where: { id: res.body.recurring.id } });
    expect(rule.pausedAt).not.toBeNull();
    expect(rule.pauseReason).toMatch(/left the group/);
    expect(today <= future).toBe(true);
  });
});

describe('exports and report', () => {
  it('exports CSV with formula injection neutralised and audits it', async () => {
    const { asha, ben, groupId } = await trio();
    await asha.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(asha.id, [asha.id, ben.id], 1000, '=HYPERLINK("http://x")'));
    const res = await ben.client.get(`/api/v1/groups/${groupId}/export?kind=expenses`);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(await prisma.auditLog.count({ where: { action: 'GROUP_EXPORTED' } })).toBe(1);

    const report = await ben.client.get(`/api/v1/groups/${groupId}/report`);
    expect(report.status).toBe(200);
    expect(report.body.expenses).toHaveLength(1);
  });
});

describe('payment reminders and UPI', () => {
  it('shows the payee UPI ID to the debtor and lets the creditor remind once a day', async () => {
    const { asha, ben, groupId } = await trio();
    expect((await asha.client.patch('/api/v1/account/preferences', { upiId: 'not a upi' })).status).toBe(400);
    expect((await asha.client.patch('/api/v1/account/preferences', { upiId: 'asha.rao@okaxis' })).status).toBe(200);
    await asha.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(asha.id, [asha.id, ben.id], 10000));

    const benView = await ben.client.get(`/api/v1/groups/${groupId}/balances`);
    expect(benView.body.suggestedTransfers[0]).toMatchObject({ fromUserId: ben.id, toUserId: asha.id, toUpiId: 'asha.rao@okaxis' });
    const ashaView = await asha.client.get(`/api/v1/groups/${groupId}/balances`);
    expect(ashaView.body.suggestedTransfers[0]).toMatchObject({ toUpiId: null, canRemind: true });

    expect((await ben.client.post(`/api/v1/groups/${groupId}/reminders`, { userId: asha.id })).body.error.code).toBe('NOTHING_OWED');
    const sent = await asha.client.post(`/api/v1/groups/${groupId}/reminders`, { userId: ben.id });
    expect(sent.status).toBe(201);
    await new Promise((r) => setTimeout(r, 50));
    expect(devOutbox.some((m) => m.to === ben.email && /reminder/i.test(m.subject))).toBe(true);
    expect((await asha.client.post(`/api/v1/groups/${groupId}/reminders`, { userId: ben.id })).status).toBe(429);
  });

  it('respects the reminder opt-out', async () => {
    const { asha, ben, groupId } = await trio();
    await ben.client.patch('/api/v1/account/preferences', { emailReminders: false });
    await asha.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(asha.id, [asha.id, ben.id], 10000));
    const res = await asha.client.post(`/api/v1/groups/${groupId}/reminders`, { userId: ben.id });
    expect(res.body).toEqual({ sent: false, reason: 'OPTED_OUT' });
  });
});

describe('weekly summary', () => {
  it('emails opted-in users with balances once per week', async () => {
    const { asha, ben, chen, groupId } = await trio();
    await asha.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(asha.id, [asha.id, ben.id], 10000));
    await chen.client.patch('/api/v1/account/preferences', { weeklySummary: false });
    const later = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
    devOutbox.length = 0;
    const first = await runWeeklySummaries(later);
    expect(first.sent).toBe(2);
    expect(devOutbox.map((m) => m.to).sort()).toEqual([asha.email, ben.email].sort());
    expect((await runWeeklySummaries(later)).sent).toBe(0);
  });
});

describe('account data export and deletion', () => {
  it('exports the user’s own data as an Excel file without secrets', async () => {
    const { asha, ben, groupId } = await trio();
    await asha.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(asha.id, [asha.id, ben.id], 1000));
    const res = await asha.client.get('/api/v1/account/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml.sheet');
    expect(res.headers['content-disposition']).toContain('attachment');
    expect(res.headers['content-disposition']).toContain('.xlsx');
    expect(res.text.startsWith('PK')).toBe(true);
    expect(res.text).not.toMatch(/passwordHash|argon2|tokenHash|mfaSecret/);
  });

  it('blocks deletion while money is owed, then anonymises the account', async () => {
    const { asha, ben, groupId } = await trio();
    await asha.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(asha.id, [asha.id, ben.id], 1000));

    expect((await ben.client.post('/api/v1/account/delete', { password: 'wrong-password', confirm: 'DELETE' })).status).toBe(401);
    const blocked = await ben.client.post('/api/v1/account/delete', { password: PASSWORD, confirm: 'DELETE' });
    expect(blocked.body.error.code).toBe('OUTSTANDING_BALANCE');

    await asha.client.post(`/api/v1/groups/${groupId}/settlements`, { fromUserId: ben.id, toUserId: asha.id, amountPaise: 500, settledOn: '2026-09-13' });
    const solo = await ben.client.post('/api/v1/groups', { name: 'Just me' });
    const done = await ben.client.post('/api/v1/account/delete', { password: PASSWORD, confirm: 'DELETE' });
    expect(done.status).toBe(200);
    expect(done.body.groupsDeleted).toBe(1);

    const row = await prisma.user.findUniqueOrThrow({ where: { id: ben.id } });
    expect(row).toMatchObject({ name: 'Deleted user', status: 'DISABLED', passwordHash: null });
    expect(row.email).not.toBe(ben.email);
    expect(await prisma.group.findUnique({ where: { id: solo.body.group.id } })).toBeNull();
    // History in the shared group stays intact.
    expect(await prisma.expense.count({ where: { groupId } })).toBe(1);
    expect((await ben.client.get('/api/v1/auth/me')).status).toBe(401);
    const login = await new Client().init().then((c) => c.post('/api/v1/auth/login', { email: ben.email, password: PASSWORD }));
    expect(login.status).toBe(401);
  });

  it('stops the last owner from abandoning a shared group', async () => {
    const { asha } = await trio();
    const res = await asha.client.post('/api/v1/account/delete', { password: PASSWORD, confirm: 'DELETE' });
    expect(res.body.error.code).toBe('LAST_OWNER');
  });
});

describe('security alerts', () => {
  it('raises one alert for repeated failed logins and lets admins acknowledge it', async () => {
    const victim = await createCustomer('Victim User');
    const admin = await createAdmin();
    const attacker = await new Client().init();
    for (let i = 0; i < 10; i += 1) {
      await attacker.post('/api/v1/auth/login', { email: victim.email, password: `wrong-${i}` });
    }
    devOutbox.length = 0;
    expect((await runSecurityAlerts()).raised).toBeGreaterThanOrEqual(1);
    expect((await runSecurityAlerts()).raised).toBe(0);
    expect(devOutbox.some((m) => m.to === admin.email)).toBe(true);

    expect((await victim.client.get('/api/v1/admin/alerts')).status).toBe(403);
    const list = await admin.client.get('/api/v1/admin/alerts');
    const alert = list.body.alerts.find((a: { rule: string }) => a.rule === 'FAILED_LOGINS_BY_ACCOUNT');
    expect(alert.summary).toContain(victim.email);
    expect(JSON.stringify(list.body)).not.toMatch(/passwordHash|tokenHash/);

    const ack = await admin.client.post(`/api/v1/admin/alerts/${alert.id}/acknowledge`, { note: 'User forgot their password' });
    expect(ack.status).toBe(204);
    expect((await admin.client.post(`/api/v1/admin/alerts/${alert.id}/acknowledge`, {})).status).toBe(404);
    expect(await prisma.auditLog.count({ where: { action: 'ADMIN_ALERT_ACKNOWLEDGED' } })).toBe(1);
  });
});

describe('Google sign-in', () => {
  it('is hidden when not configured', async () => {
    const client = await new Client().init();
    expect((await client.get('/api/v1/auth/google/start')).status).toBe(404);
    expect((await client.get('/api/v1/public/settings')).body.googleEnabled).toBe(false);
  });
});
