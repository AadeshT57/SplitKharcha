import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { currentStep, totpAt } from '../../src/lib/totp.js';
import {
  PASSWORD,
  Client,
  createAdmin,
  createCustomer,
  createGroup,
  equalExpense,
  resetDatabase,
  tokenFromEmail,
} from '../helpers.js';

beforeEach(resetDatabase);
afterAll(() => prisma.$disconnect());

describe('administrator login with mandatory MFA', () => {
  it('requires a TOTP code after a correct password', async () => {
    const admin = await createAdmin();
    const client = await new Client().init();
    const res = await client.post('/api/v1/auth/login', { email: admin.email, password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('MFA_REQUIRED');
  });

  it('rejects a wrong code and records the failure', async () => {
    const admin = await createAdmin();
    const client = await new Client().init();
    const res = await client.post('/api/v1/auth/login', { email: admin.email, password: PASSWORD, totpCode: '000000' });
    expect(res.body.error.code).toBe('MFA_INVALID');
    expect(await prisma.auditLog.count({ where: { action: 'LOGIN_MFA_FAILED', targetId: admin.id } })).toBe(1);
  });

  it('rejects replay of an already-used code', async () => {
    const admin = await createAdmin();
    const code = await admin.freshCode();
    const a = await new Client().init();
    await a.post('/api/v1/auth/login', { email: admin.email, password: PASSWORD, totpCode: code }).expect(200);
    const b = await new Client().init();
    const replay = await b.post('/api/v1/auth/login', { email: admin.email, password: PASSWORD, totpCode: code });
    expect(replay.body.error.code).toBe('MFA_INVALID');
  });

  it('refuses admins without enrolled MFA', async () => {
    const admin = await createAdmin();
    await prisma.user.update({ where: { id: admin.id }, data: { mfaEnabledAt: null, mfaSecretEnc: null } });
    const client = await new Client().init();
    const res = await client.post('/api/v1/auth/login', { email: admin.email, password: PASSWORD, totpCode: totpAt(admin.totpSecret, currentStep()) });
    expect(res.body.error.code).toBe('MFA_SETUP_REQUIRED');
  });

  it('a password reset does not bypass MFA', async () => {
    const admin = await createAdmin();
    const client = await new Client().init();
    await client.post('/api/v1/auth/forgot-password', { email: admin.email }).expect(202);
    await client.post('/api/v1/auth/reset-password', { token: tokenFromEmail(admin.email), password: 'AdminNewPass42' }).expect(200);
    await admin.client.get('/api/v1/auth/me').expect(401);
    const res = await client.post('/api/v1/auth/login', { email: admin.email, password: 'AdminNewPass42' });
    expect(res.body.error.code).toBe('MFA_REQUIRED');
  });
});

describe('admin portal APIs', () => {
  it('dashboard returns platform counts without monetary amounts', async () => {
    const admin = await createAdmin();
    const alice = await createCustomer('Alice');
    const groupId = await createGroup(alice);
    await alice.client.post(`/api/v1/groups/${groupId}/expenses`, equalExpense(alice.id, [alice.id], 12345)).expect(201);

    const res = await admin.client.get('/api/v1/admin/dashboard').expect(200);
    expect(res.body.stats.customers.total).toBe(1);
    expect(res.body.stats.groups.total).toBe(1);
    expect(res.body.stats.expenses.total).toBe(1);
    expect(JSON.stringify(res.body)).not.toContain('12345');
  });

  it('user search and detail never expose secrets', async () => {
    const admin = await createAdmin();
    const alice = await createCustomer('Alice Searchable');
    const list = await admin.client.get('/api/v1/admin/users?q=searchable').expect(200);
    expect(list.body.users).toHaveLength(1);

    const detail = await admin.client.get(`/api/v1/admin/users/${alice.id}`).expect(200);
    const json = JSON.stringify(detail.body);
    for (const forbidden of ['passwordHash', 'tokenHash', 'mfaSecretEnc', '$argon2']) expect(json).not.toContain(forbidden);
    expect(await prisma.auditLog.count({ where: { action: 'ADMIN_VIEWED_USER', targetId: alice.id } })).toBe(1);
  });

  it('suspension requires a reason, revokes sessions immediately and is audited', async () => {
    const admin = await createAdmin();
    const alice = await createCustomer('Alice');

    await admin.client.patch(`/api/v1/admin/users/${alice.id}/status`, { status: 'SUSPENDED' }).expect(400);
    await admin.client.patch(`/api/v1/admin/users/${alice.id}/status`, { status: 'SUSPENDED', reason: 'Reported for abusive content' }).expect(200);

    await alice.client.get('/api/v1/auth/me').expect(401);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'ADMIN_USER_SUSPENDED', targetId: alice.id } });
    expect(log.actorId).toBe(admin.id);
    expect(log.metadata).toMatchObject({ reason: 'Reported for abusive content', sessionsRevoked: 1 });

    await admin.client.patch(`/api/v1/admin/users/${alice.id}/status`, { status: 'ACTIVE', reason: 'Appeal reviewed and accepted' }).expect(200);
    await (await new Client().init()).post('/api/v1/auth/login', { email: alice.email, password: PASSWORD }).expect(200);
  });

  it('cannot suspend administrators or itself', async () => {
    const admin = await createAdmin('First');
    const other = await createAdmin('Second');
    await admin.client.patch(`/api/v1/admin/users/${admin.id}/status`, { status: 'SUSPENDED', reason: 'Testing self suspension' }).expect(403);
    await admin.client.patch(`/api/v1/admin/users/${other.id}/status`, { status: 'SUSPENDED', reason: 'Testing admin suspension' }).expect(403);
  });

  it('there is no endpoint to set another user’s password', async () => {
    const admin = await createAdmin();
    const alice = await createCustomer('Alice');
    const res = await admin.client.patch(`/api/v1/admin/users/${alice.id}`, { password: 'Hijacked123' });
    expect(res.status).toBe(404);
  });

  it('audit logs are filterable', async () => {
    const admin = await createAdmin();
    await createCustomer('Alice');
    const res = await admin.client.get('/api/v1/admin/audit-logs?action=USER_REGISTERED').expect(200);
    expect(res.body.logs).toHaveLength(1);
    expect(res.body.actions).toContain('LOGIN_FAILED');
    expect(res.body.actions).not.toContain('EXPENSE_CREATED');
  });

  it('reports return 12 months of aggregate counts', async () => {
    const admin = await createAdmin();
    await createCustomer('Alice');
    const res = await admin.client.get('/api/v1/admin/reports').expect(200);
    expect(res.body.months).toHaveLength(12);
    expect(res.body.series.signups.at(-1)).toBeGreaterThanOrEqual(1);
  });

  it('settings changes are validated and audited', async () => {
    const admin = await createAdmin();
    await admin.client.patch('/api/v1/admin/settings', { invitationExpiryDays: 99 }).expect(400);
    const res = await admin.client.patch('/api/v1/admin/settings', { announcement: 'Maintenance on Sunday', registrationEnabled: false }).expect(200);
    expect(res.body.settings.registrationEnabled).toBe(false);
    const pub = await admin.client.get('/api/v1/public/settings');
    expect(pub.body).toEqual({ googleEnabled: false, registrationEnabled: false, announcement: 'Maintenance on Sunday' });
    expect(await prisma.auditLog.count({ where: { action: 'ADMIN_SETTINGS_UPDATED' } })).toBe(1);
  });

  it('customers’ groups, expenses and repayments are never visible to admins, by any route', async () => {
    const admin = await createAdmin();
    const alice = await createCustomer('Alice');
    const bob = await createCustomer('Bob');
    const groupId = await createGroup(alice, 'Secret Goa Trip', [bob]);
    const expense = await alice.client
      .post(`/api/v1/groups/${groupId}/expenses`, { ...equalExpense(alice.id, [alice.id, bob.id], 98765), description: 'Private dinner' })
      .expect(201);
    await alice.client
      .post(`/api/v1/groups/${groupId}/settlements`, { fromUserId: bob.id, toUserId: alice.id, amountPaise: 1111, settledOn: '2026-09-15', method: 'CASH' })
      .expect(201);
    const g = `/api/v1/groups/${groupId}`;

    // The old exceptional-access route no longer exists.
    await admin.client.post(`/api/v1/admin/groups/${groupId}/financial-access`, { reason: 'Customer support ticket: disputed balance' }).expect(404);
    for (const path of [g, `${g}/balances`, `${g}/expenses`, `${g}/expenses/${expense.body.expense.id}`, `${g}/settlements`, `${g}/members`, `${g}/activity`, '/api/v1/groups', '/api/v1/dashboard']) {
      expect((await admin.client.get(path)).status, path).toBe(403);
    }

    const leaks = ['Secret Goa Trip', 'Private dinner', '98765', '1111', groupId];
    const paths = [
      `/api/v1/admin/users/${alice.id}`,
      '/api/v1/admin/users',
      '/api/v1/admin/audit-logs?pageSize=100',
      '/api/v1/admin/audit-logs?action=EXPENSE_CREATED',
      '/api/v1/admin/audit-logs?action=SETTLEMENT_RECORDED',
      '/api/v1/admin/dashboard',
      '/api/v1/admin/reports',
    ];
    const responses = await Promise.all(paths.map((p) => admin.client.get(p)));
    responses.forEach((res, i) => {
      expect(res.status, paths[i]).toBe(200);
      const json = JSON.stringify(res.body);
      for (const secret of leaks) expect(json, paths[i]).not.toContain(secret);
    });
    expect(responses[3]!.body.logs).toHaveLength(0);
    expect(responses[0]!.body.user).not.toHaveProperty('groups');
  });

  it('operational health is available to admins', async () => {
    const admin = await createAdmin();
    const res = await admin.client.get('/api/v1/admin/health').expect(200);
    expect(res.body.database).toBe('up');
  });
});

describe('every route enforces the caller’s role on the server', () => {
  const ID = 'c000000000000000000000000';
  const adminRoutes: Array<[string, string]> = [
    ['GET', '/api/v1/admin/dashboard'],
    ['GET', '/api/v1/admin/users'],
    ['GET', `/api/v1/admin/users/${ID}`],
    ['PATCH', `/api/v1/admin/users/${ID}/status`],
    ['GET', '/api/v1/admin/audit-logs'],
    ['GET', '/api/v1/admin/reports'],
    ['GET', '/api/v1/admin/settings'],
    ['PATCH', '/api/v1/admin/settings'],
    ['GET', '/api/v1/admin/alerts'],
    ['POST', `/api/v1/admin/alerts/${ID}/acknowledge`],
    ['POST', '/api/v1/admin/alerts/scan'],
    ['GET', '/api/v1/admin/health'],
  ];
  const customerRoutes: Array<[string, string]> = [
    ['GET', '/api/v1/dashboard'],
    ['GET', '/api/v1/groups'],
    ['POST', '/api/v1/groups'],
    ['GET', `/api/v1/groups/${ID}`],
    ['GET', `/api/v1/groups/${ID}/balances`],
    ['GET', `/api/v1/groups/${ID}/expenses`],
    ['POST', `/api/v1/groups/${ID}/expenses`],
    ['GET', `/api/v1/groups/${ID}/settlements`],
    ['POST', `/api/v1/groups/${ID}/settlements`],
    ['GET', `/api/v1/groups/${ID}/members`],
    ['GET', `/api/v1/groups/${ID}/export?kind=expenses`],
    ['POST', '/api/v1/invitations/preview'],
    ['POST', '/api/v1/invitations/accept'],
    ['GET', '/api/v1/fx/rate?from=USD&to=INR'],
  ];
  const call = (client: Client, method: string, path: string) => {
    switch (method) {
      case 'POST':
        return client.post(path, {});
      case 'PATCH':
        return client.patch(path, {});
      default:
        return client.get(path);
    }
  };

  it('customers get 403 on every admin route', async () => {
    const alice = await createCustomer('Alice');
    for (const [method, path] of adminRoutes) expect((await call(alice.client, method, path)).status, `${method} ${path}`).toBe(403);
  });

  it('admins get 403 on every customer route', async () => {
    const admin = await createAdmin();
    for (const [method, path] of customerRoutes) expect((await call(admin.client, method, path)).status, `${method} ${path}`).toBe(403);
  });

  it('anonymous callers get 401 everywhere', async () => {
    const anon = await new Client().init();
    for (const [method, path] of [...adminRoutes, ...customerRoutes]) {
      expect((await call(anon, method, path)).status, `${method} ${path}`).toBe(401);
    }
  });

  it('a role claimed in the request is ignored', async () => {
    const alice = await createCustomer('Alice');
    const res = await alice.client.get('/api/v1/admin/users').set('X-Role', 'ADMIN').query({ role: 'ADMIN' });
    expect(res.status).toBe(403);
    await alice.client.patch('/api/v1/account/profile', { role: 'ADMIN', name: 'Alice' });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: alice.id } })).role).toBe('CUSTOMER');
  });
});

describe('invitation links', () => {
  it('lets a customer join through a link; the token is stored only as a hash', async () => {
    const owner = await createCustomer('Owner');
    const friend = await createCustomer('Friend');
    const groupId = await createGroup(owner, 'Flat');

    const created = await owner.client.post(`/api/v1/groups/${groupId}/invitations`, { maxUses: 2 }).expect(201);
    const token = new URL(created.body.inviteUrl).searchParams.get('token')!;
    expect(await prisma.invitation.count({ where: { tokenHash: token } })).toBe(0);

    const preview = await friend.client.post('/api/v1/invitations/preview', { token }).expect(200);
    expect(preview.body.invitation).toMatchObject({ groupName: 'Flat', alreadyMember: false });

    const accepted = await friend.client.post('/api/v1/invitations/accept', { token }).expect(200);
    expect(accepted.body.groupId).toBe(groupId);
    await friend.client.get(`/api/v1/groups/${groupId}`).expect(200);

    // Accepting again is a no-op that does not consume another use.
    await friend.client.post('/api/v1/invitations/accept', { token }).expect(200);
    expect((await prisma.invitation.findFirstOrThrow()).useCount).toBe(1);
  });

  it('enforces max uses, expiry and revocation', async () => {
    const owner = await createCustomer('Owner');
    const a = await createCustomer('A');
    const b = await createCustomer('B');
    const c = await createCustomer('C');
    const groupId = await createGroup(owner);

    const one = await owner.client.post(`/api/v1/groups/${groupId}/invitations`, { maxUses: 1 });
    const t1 = new URL(one.body.inviteUrl).searchParams.get('token')!;
    await a.client.post('/api/v1/invitations/accept', { token: t1 }).expect(200);
    expect((await b.client.post('/api/v1/invitations/accept', { token: t1 })).body.error.code).toBe('INVITATION_INVALID');

    const two = await owner.client.post(`/api/v1/groups/${groupId}/invitations`, {});
    const t2 = new URL(two.body.inviteUrl).searchParams.get('token')!;
    await prisma.invitation.update({ where: { id: two.body.invitation.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await b.client.post('/api/v1/invitations/accept', { token: t2 }).expect(400);

    const three = await owner.client.post(`/api/v1/groups/${groupId}/invitations`, {});
    const t3 = new URL(three.body.inviteUrl).searchParams.get('token')!;
    await owner.client.delete(`/api/v1/groups/${groupId}/invitations/${three.body.invitation.id}`).expect(204);
    await c.client.post('/api/v1/invitations/accept', { token: t3 }).expect(400);
  });

  it('concurrent accepts cannot exceed max uses', async () => {
    const owner = await createCustomer('Owner');
    const people = await Promise.all([createCustomer('P1'), createCustomer('P2'), createCustomer('P3')]);
    const groupId = await createGroup(owner);
    const inv = await owner.client.post(`/api/v1/groups/${groupId}/invitations`, { maxUses: 1 });
    const token = new URL(inv.body.inviteUrl).searchParams.get('token')!;
    const results = await Promise.all(people.map((p) => p.client.post('/api/v1/invitations/accept', { token })));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(await prisma.groupMember.count({ where: { groupId } })).toBe(2);
  });

  it('admins cannot accept invitations', async () => {
    const owner = await createCustomer('Owner');
    const admin = await createAdmin();
    const groupId = await createGroup(owner);
    const inv = await owner.client.post(`/api/v1/groups/${groupId}/invitations`, {});
    const token = new URL(inv.body.inviteUrl).searchParams.get('token')!;
    await admin.client.post('/api/v1/invitations/accept', { token }).expect(403);
  });
});
