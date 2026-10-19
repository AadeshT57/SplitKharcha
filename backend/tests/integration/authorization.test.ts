import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { type TestCustomer, createAdmin, createCustomer, createGroup, equalExpense, resetDatabase } from '../helpers.js';

afterAll(() => prisma.$disconnect());

describe('cross-customer data isolation', () => {
  let alice: TestCustomer;
  let bob: TestCustomer;
  let mallory: TestCustomer;
  let aliceGroup: string;
  let malloryGroup: string;
  let aliceExpense: string;
  let aliceSettlement: string;

  beforeEach(async () => {
    await resetDatabase();
    alice = await createCustomer('Alice');
    bob = await createCustomer('Bob');
    mallory = await createCustomer('Mallory');
    aliceGroup = await createGroup(alice, 'Private trip', [bob]);
    malloryGroup = await createGroup(mallory, 'Mallory group');

    const exp = await alice.client.post(`/api/v1/groups/${aliceGroup}/expenses`, equalExpense(alice.id, [alice.id, bob.id], 10000));
    aliceExpense = exp.body.expense.id;
    const st = await alice.client.post(`/api/v1/groups/${aliceGroup}/settlements`, {
      fromUserId: bob.id,
      toUserId: alice.id,
      amountPaise: 2000,
      settledOn: '2026-09-13',
    });
    aliceSettlement = st.body.settlement.id;
  });

  it('hides another customer’s group entirely (404, not 403)', async () => {
    const res = await mallory.client.get(`/api/v1/groups/${aliceGroup}`);
    expect(res.status).toBe(404);
    const list = await mallory.client.get('/api/v1/groups');
    expect(list.body.groups.map((g: { id: string }) => g.id)).toEqual([malloryGroup]);
  });

  it.each([
    ['GET', 'expenses'],
    ['GET', 'balances'],
    ['GET', 'settlements'],
    ['GET', 'members'],
    ['GET', 'invitations'],
  ])('blocks %s /groups/:id/%s for non-members', async (_method, path) => {
    const res = await mallory.client.get(`/api/v1/groups/${aliceGroup}/${path}`);
    expect(res.status).toBe(404);
  });

  it('blocks reading, editing and deleting another group’s expense by ID', async () => {
    await mallory.client.get(`/api/v1/groups/${aliceGroup}/expenses/${aliceExpense}`).expect(404);
    await mallory.client.put(`/api/v1/groups/${aliceGroup}/expenses/${aliceExpense}`, equalExpense(mallory.id, [mallory.id], 1)).expect(404);
    await mallory.client.delete(`/api/v1/groups/${aliceGroup}/expenses/${aliceExpense}`).expect(404);
  });

  it('blocks IDOR through the attacker’s own group path', async () => {
    // Mallory is a member of malloryGroup, but the expense belongs to aliceGroup.
    await mallory.client.get(`/api/v1/groups/${malloryGroup}/expenses/${aliceExpense}`).expect(404);
    await mallory.client.put(`/api/v1/groups/${malloryGroup}/expenses/${aliceExpense}`, equalExpense(mallory.id, [mallory.id], 1)).expect(404);
    await mallory.client.delete(`/api/v1/groups/${malloryGroup}/expenses/${aliceExpense}`).expect(404);
    await mallory.client.delete(`/api/v1/groups/${malloryGroup}/settlements/${aliceSettlement}`).expect(404);
    expect(await prisma.expense.count({ where: { id: aliceExpense } })).toBe(1);
  });

  it('cannot write into another customer’s group', async () => {
    await mallory.client.post(`/api/v1/groups/${aliceGroup}/expenses`, equalExpense(mallory.id, [mallory.id], 500)).expect(404);
    await mallory.client.post(`/api/v1/groups/${aliceGroup}/members`, { email: mallory.email }).expect(404);
    await mallory.client.patch(`/api/v1/groups/${aliceGroup}`, { name: 'pwned' }).expect(404);
  });

  it('cannot charge an expense to people outside the group', async () => {
    const res = await mallory.client.post(`/api/v1/groups/${malloryGroup}/expenses`, equalExpense(alice.id, [mallory.id, alice.id], 500));
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('NOT_GROUP_MEMBER');
  });

  it('cannot record a settlement involving outsiders', async () => {
    const res = await mallory.client.post(`/api/v1/groups/${malloryGroup}/settlements`, {
      fromUserId: mallory.id,
      toUserId: alice.id,
      amountPaise: 100,
      settledOn: '2026-09-13',
    });
    expect(res.status).toBe(403);
  });

  it('a removed member loses access immediately', async () => {
    // Settle Bob's remaining balance (he owes 3000) so he can be removed.
    await alice.client.post(`/api/v1/groups/${aliceGroup}/settlements`, { fromUserId: bob.id, toUserId: alice.id, amountPaise: 3000, settledOn: '2026-09-14' });
    await alice.client.delete(`/api/v1/groups/${aliceGroup}/members/${bob.id}`).expect(204);
    await bob.client.get(`/api/v1/groups/${aliceGroup}`).expect(404);
    await bob.client.get(`/api/v1/groups/${aliceGroup}/expenses/${aliceExpense}`).expect(404);
  });

  it('rejects malformed IDs without leaking errors', async () => {
    const res = await alice.client.get(`/api/v1/groups/${encodeURIComponent("' OR 1=1 --")}`);
    expect(res.status).toBe(404);
  });
});

describe('role separation', () => {
  beforeEach(resetDatabase);

  it('customers cannot reach any admin endpoint', async () => {
    const customer = await createCustomer('Curious');
    for (const path of ['/dashboard', '/users', '/audit-logs', '/reports', '/settings', '/health']) {
      const res = await customer.client.get(`/api/v1/admin${path}`);
      expect(res.status, path).toBe(403);
    }
    await customer.client.patch('/api/v1/admin/settings', { registrationEnabled: false }).expect(403);
  });

  it('admins have no implicit access to customer groups or expenses', async () => {
    const admin = await createAdmin();
    const alice = await createCustomer('Alice');
    const groupId = await createGroup(alice, 'Private');
    await admin.client.get('/api/v1/groups').expect(403);
    await admin.client.get(`/api/v1/groups/${groupId}`).expect(403);
    await admin.client.get(`/api/v1/groups/${groupId}/expenses`).expect(403);
    await admin.client.post('/api/v1/groups', { name: 'Admin group' }).expect(403);
    await admin.client.get('/api/v1/dashboard').expect(403);
  });

  it('unauthenticated requests are rejected everywhere', async () => {
    const { default: request } = await import('supertest');
    const { app } = await import('../helpers.js');
    for (const path of ['/api/v1/groups', '/api/v1/dashboard', '/api/v1/admin/dashboard', '/api/v1/account/sessions', '/api/v1/auth/me']) {
      expect((await request(app).get(path)).status, path).toBe(401);
    }
  });
});

describe('group roles', () => {
  beforeEach(resetDatabase);

  it('members cannot manage membership, rename or archive', async () => {
    const owner = await createCustomer('Owner');
    const member = await createCustomer('Member');
    const extra = await createCustomer('Extra');
    const groupId = await createGroup(owner, 'G', [member]);
    await member.client.post(`/api/v1/groups/${groupId}/members`, { email: extra.email }).expect(403);
    await member.client.patch(`/api/v1/groups/${groupId}`, { name: 'x' }).expect(403);
    await member.client.post(`/api/v1/groups/${groupId}/archive`).expect(403);
    await member.client.delete(`/api/v1/groups/${groupId}/members/${owner.id}`).expect(403);
    await member.client.post(`/api/v1/groups/${groupId}/invitations`, {}).expect(403);
  });

  it('a member can leave, but the last owner cannot', async () => {
    const owner = await createCustomer('Owner');
    const member = await createCustomer('Member');
    const groupId = await createGroup(owner, 'G', [member]);
    const res = await owner.client.delete(`/api/v1/groups/${groupId}/members/${owner.id}`);
    expect(res.body.error.code).toBe('LAST_OWNER');
    await member.client.delete(`/api/v1/groups/${groupId}/members/${member.id}`).expect(204);
  });

  it('cannot remove a member who still has an outstanding balance', async () => {
    const owner = await createCustomer('Owner');
    const member = await createCustomer('Member');
    const groupId = await createGroup(owner, 'G', [member]);
    await owner.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(owner.id, [owner.id, member.id], 1000)).expect(201);
    const res = await owner.client.delete(`/api/v1/groups/${groupId}/members/${member.id}`);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('OUTSTANDING_BALANCE');
  });

  it('only verified, active customers can be added by email', async () => {
    const owner = await createCustomer('Owner');
    const pending = await createCustomer('Pending', { verify: false });
    const admin = await createAdmin();
    const groupId = await createGroup(owner);
    for (const email of [pending.email, admin.email, 'nobody@example.com']) {
      const res = await owner.client.post(`/api/v1/groups/${groupId}/members`, { email });
      expect(res.body.error.code).toBe('USER_NOT_AVAILABLE');
    }
  });
});
