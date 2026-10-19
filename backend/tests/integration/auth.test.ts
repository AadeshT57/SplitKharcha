import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { rateLimitConfig } from '../../src/common/middleware/rateLimit.js';
import { prisma } from '../../src/lib/prisma.js';
import { devOutbox } from '../../src/modules/email/email.service.js';
import { PASSWORD, Client, app, createCustomer, resetDatabase, tokenFromEmail, uniqueEmail } from '../helpers.js';

beforeEach(resetDatabase);
afterAll(() => prisma.$disconnect());

describe('health', () => {
  it('reports liveness and database readiness', async () => {
    expect((await request(app).get('/api/health')).body).toEqual({ status: 'ok' });
    const ready = await request(app).get('/api/health/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.database).toBe('up');
  });

  it('sets security headers and hides the framework', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
  });
});

describe('CSRF protection', () => {
  it('rejects state-changing requests without a CSRF token', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ email: 'a@b.co', password: 'x' });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_TOKEN_INVALID');
  });

  it('rejects a header that does not match the cookie', async () => {
    const agent = request.agent(app);
    await agent.get('/api/v1/auth/csrf');
    const res = await agent.post('/api/v1/auth/login').set('X-CSRF-Token', 'forged').send({ email: 'a@b.co', password: 'x' });
    expect(res.status).toBe(403);
  });

  it('rejects requests from an untrusted Origin', async () => {
    const client = await new Client().init();
    const res = await client.post('/api/v1/auth/login', { email: 'a@b.co', password: 'x' }).set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('CSRF_ORIGIN_REJECTED');
  });
});

describe('registration', () => {
  it('always creates a CUSTOMER, ignoring any role supplied by the client', async () => {
    const client = await new Client().init();
    const email = uniqueEmail();
    const res = await client.post('/api/v1/auth/register', { name: 'Mallory', email, password: PASSWORD, role: 'ADMIN' });
    expect(res.status).toBe(202);
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.role).toBe('CUSTOMER');
    expect(user.status).toBe('PENDING_VERIFICATION');
    expect(user.passwordHash).not.toContain(PASSWORD);
  });

  it('rejects an email that is already registered, in any letter case, without changing the account', async () => {
    const client = await new Client().init();
    const email = uniqueEmail();
    const first = await client.post('/api/v1/auth/register', { name: 'A', email, password: PASSWORD });
    expect(first.status).toBe(202);
    const before = await prisma.user.findUniqueOrThrow({ where: { email }, select: { name: true, passwordHash: true } });
    await new Promise((r) => setTimeout(r, 50));
    const emailsBefore = devOutbox.filter((m) => m.to === email).length;

    const second = await client.post('/api/v1/auth/register', { name: 'B', email: email.toUpperCase(), password: `${PASSWORD}x` });
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('EMAIL_TAKEN');
    await new Promise((r) => setTimeout(r, 50));
    expect(devOutbox.filter((m) => m.to === email).length).toBe(emailsBefore);
    expect(await prisma.user.count({ where: { email } })).toBe(1);
    expect(await prisma.user.findUniqueOrThrow({ where: { email }, select: { name: true, passwordHash: true } })).toEqual(before);
  });

  it('normalises email case', async () => {
    const client = await new Client().init();
    const email = uniqueEmail();
    await client.post('/api/v1/auth/register', { name: 'A', email: email.toUpperCase(), password: PASSWORD });
    expect(await prisma.user.findUnique({ where: { email } })).not.toBeNull();
  });

  it('enforces password rules', async () => {
    const client = await new Client().init();
    const res = await client.post('/api/v1/auth/register', { name: 'A', email: uniqueEmail(), password: 'short' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('is blocked when an admin closes registration', async () => {
    await prisma.platformSetting.create({ data: { key: 'registrationEnabled', value: false } });
    const client = await new Client().init();
    const res = await client.post('/api/v1/auth/register', { name: 'A', email: uniqueEmail(), password: PASSWORD });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('REGISTRATION_CLOSED');
  });
});

describe('email verification', () => {
  it('lets an unverified user log in but blocks customer features until verified', async () => {
    const user = await createCustomer('Pending', { verify: false });
    const me = await user.client.get('/api/v1/auth/me');
    expect(me.body.user.status).toBe('PENDING_VERIFICATION');
    const groups = await user.client.get('/api/v1/groups');
    expect(groups.status).toBe(403);
    expect(groups.body.error.code).toBe('EMAIL_NOT_VERIFIED');

    await user.client.post('/api/v1/auth/verify-email', { token: tokenFromEmail(user.email) }).expect(200);
    await user.client.get('/api/v1/groups').expect(200);
  });

  it('verification tokens are single use and stored only as hashes', async () => {
    const user = await createCustomer('Once', { verify: false });
    const token = tokenFromEmail(user.email);
    const stored = await prisma.emailVerificationToken.findMany({ where: { userId: user.id } });
    expect(stored.every((t) => t.tokenHash !== token)).toBe(true);

    await user.client.post('/api/v1/auth/verify-email', { token }).expect(200);
    const reuse = await user.client.post('/api/v1/auth/verify-email', { token });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe('INVALID_OR_EXPIRED_TOKEN');
  });

  it('rejects expired verification tokens', async () => {
    const user = await createCustomer('Late', { verify: false });
    await prisma.emailVerificationToken.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await user.client.post('/api/v1/auth/verify-email', { token: tokenFromEmail(user.email) });
    expect(res.status).toBe(400);
  });

  it('never lifts a suspension', async () => {
    const user = await createCustomer('Sus', { verify: false });
    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
    await new Client().init().then((c) => c.post('/api/v1/auth/verify-email', { token: tokenFromEmail(user.email) }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).status).toBe('SUSPENDED');
  });
});

describe('login and sessions', () => {
  it('uses the same generic error for unknown email and wrong password', async () => {
    const user = await createCustomer('Login');
    const client = await new Client().init();
    const wrongPassword = await client.post('/api/v1/auth/login', { email: user.email, password: 'WrongPassword1' });
    const unknownEmail = await client.post('/api/v1/auth/login', { email: uniqueEmail(), password: 'WrongPassword1' });
    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body).toEqual(unknownEmail.body);
  });

  it('sets an HttpOnly session cookie and stores only its hash', async () => {
    const user = await createCustomer('Cookie');
    const client = await new Client().init();
    const res = await client.post('/api/v1/auth/login', { email: user.email, password: PASSWORD });
    const cookie = (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('sc_session='))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const raw = cookie.split(';')[0]!.split('=')[1]!;
    expect(await prisma.session.count({ where: { tokenHash: raw } })).toBe(0);
  });

  it('issues a browser-session cookie unless "keep me signed in" is chosen', async () => {
    const user = await createCustomer('Remember');
    const sessionCookie = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('sc_session='))!;

    const brief = await new Client().init();
    const briefCookie = sessionCookie(await brief.post('/api/v1/auth/login', { email: user.email, password: PASSWORD }).expect(200));
    expect(briefCookie).not.toMatch(/Max-Age|Expires/i);

    const kept = await new Client().init();
    const keptCookie = sessionCookie(await kept.post('/api/v1/auth/login', { email: user.email, password: PASSWORD, rememberMe: true }).expect(200));
    expect(keptCookie).toMatch(/Max-Age=604800/i);

    const sessions = await prisma.session.findMany({ where: { userId: user.id, revokedAt: null }, select: { persistent: true } });
    expect(sessions.map((s) => s.persistent).sort()).toEqual([false, false, true]);

    // Rotation after a password change keeps the user's choice.
    const rotated = sessionCookie(
      await kept.post('/api/v1/account/change-password', { currentPassword: PASSWORD, newPassword: 'AnotherPass2026' }).expect(200),
    );
    expect(rotated).toMatch(/Max-Age=604800/i);
  });

  it('returns no secrets from /me', async () => {
    const user = await createCustomer('Me');
    const res = await user.client.get('/api/v1/auth/me');
    expect(res.body.user).not.toHaveProperty('passwordHash');
    expect(res.body.user.role).toBe('CUSTOMER');
    expect(res.body.user.permissions).toContain('groups.use');
  });

  it('logout revokes the server-side session, not just the cookie', async () => {
    const user = await createCustomer('Logout');
    const login = await user.client.post('/api/v1/auth/login', { email: user.email, password: PASSWORD });
    const cookie = (login.headers['set-cookie'] as unknown as string[]).find((c) => c.startsWith('sc_session='))!.split(';')[0]!;
    await user.client.post('/api/v1/auth/logout').expect(204);
    // Replaying the old cookie must fail.
    await request(app).get('/api/v1/auth/me').set('Cookie', cookie).expect(401);
  });

  it('rotates the session on login: the previous session is revoked', async () => {
    const user = await createCustomer('Rotate');
    const before = await prisma.session.findMany({ where: { userId: user.id, revokedAt: null } });
    await user.client.post('/api/v1/auth/login', { email: user.email, password: PASSWORD }).expect(200);
    const after = await prisma.session.findMany({ where: { userId: user.id, revokedAt: null } });
    expect(after).toHaveLength(1);
    expect(before.map((s) => s.id)).not.toContain(after[0]!.id);
  });

  it('expires idle sessions', async () => {
    const user = await createCustomer('Idle');
    await prisma.session.updateMany({ where: { userId: user.id }, data: { lastActiveAt: new Date(Date.now() - 13 * 60 * 60 * 1000) } });
    await user.client.get('/api/v1/auth/me').expect(401);
  });

  it('expires sessions at their absolute lifetime', async () => {
    const user = await createCustomer('Absolute');
    await prisma.session.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await user.client.get('/api/v1/auth/me').expect(401);
  });

  it('blocks a suspended account immediately, even with a live session', async () => {
    const user = await createCustomer('Blocked');
    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
    const res = await user.client.get('/api/v1/groups');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_INACTIVE');
    const login = await (await new Client().init()).post('/api/v1/auth/login', { email: user.email, password: PASSWORD });
    expect(login.status).toBe(403);
  });

  it('rate-limits repeated login attempts for one email', async () => {
    rateLimitConfig.enabled = true;
    try {
      const client = await new Client().init();
      const email = uniqueEmail();
      const statuses: number[] = [];
      for (let i = 0; i < 9; i += 1) {
        statuses.push((await client.post('/api/v1/auth/login', { email, password: 'WrongPassword1' })).status);
      }
      expect(statuses.slice(0, 8).every((s) => s === 401)).toBe(true);
      expect(statuses[8]).toBe(429);
    } finally {
      rateLimitConfig.enabled = false;
    }
  });
});

describe('password recovery', () => {
  it('responds identically for unknown emails and sends nothing', async () => {
    const user = await createCustomer('Known');
    const client = await new Client().init();
    devOutbox.length = 0;
    const known = await client.post('/api/v1/auth/forgot-password', { email: user.email });
    const unknown = await client.post('/api/v1/auth/forgot-password', { email: uniqueEmail() });
    expect(known.status).toBe(202);
    expect(unknown.body).toEqual(known.body);
    expect(devOutbox).toHaveLength(1);
    expect(devOutbox[0]!.to).toBe(user.email);
  });

  it('builds reset links from the configured APP_URL, not the Host header', async () => {
    const user = await createCustomer('Host');
    const client = await new Client().init();
    await client.post('/api/v1/auth/forgot-password', { email: user.email }).set('Host', 'evil.example');
    expect(devOutbox.at(-1)!.text).toContain('http://localhost:5173/reset-password?token=');
    expect(devOutbox.at(-1)!.text).not.toContain('evil.example');
  });

  it('resets the password once, revokes every session and notifies the user', async () => {
    const user = await createCustomer('Reset');
    const anon = await new Client().init();
    await anon.post('/api/v1/auth/forgot-password', { email: user.email }).expect(202);
    const token = tokenFromEmail(user.email);

    await anon.post('/api/v1/auth/reset-password', { token, password: 'BrandNewPass99' }).expect(200);
    expect(devOutbox.at(-1)!.subject).toMatch(/password was changed/i);

    // Existing session is gone.
    await user.client.get('/api/v1/auth/me').expect(401);
    // Old password fails, new one works.
    await anon.post('/api/v1/auth/login', { email: user.email, password: PASSWORD }).expect(401);
    await anon.post('/api/v1/auth/login', { email: user.email, password: 'BrandNewPass99' }).expect(200);

    const reuse = await anon.post('/api/v1/auth/reset-password', { token, password: 'AnotherPass77' });
    expect(reuse.status).toBe(400);
    expect(reuse.body.error.code).toBe('TOKEN_USED');
  });

  it('rejects expired reset tokens', async () => {
    const user = await createCustomer('Expired');
    const anon = await new Client().init();
    await anon.post('/api/v1/auth/forgot-password', { email: user.email });
    await prisma.passwordResetToken.updateMany({ where: { userId: user.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await anon.post('/api/v1/auth/reset-password', { token: tokenFromEmail(user.email), password: 'BrandNewPass99' });
    expect(res.body.error.code).toBe('TOKEN_EXPIRED');
  });

  it('invalidates older links when a new one is requested', async () => {
    const user = await createCustomer('Twice');
    const anon = await new Client().init();
    await anon.post('/api/v1/auth/forgot-password', { email: user.email });
    const first = tokenFromEmail(user.email);
    await anon.post('/api/v1/auth/forgot-password', { email: user.email });
    const second = tokenFromEmail(user.email);
    expect((await anon.post('/api/v1/auth/reset-password', { token: first, password: 'BrandNewPass99' })).status).toBe(400);
    expect((await anon.post('/api/v1/auth/reset-password', { token: second, password: 'BrandNewPass99' })).status).toBe(200);
  });

  it('lets only one of several concurrent requests consume a token', async () => {
    const user = await createCustomer('Race');
    const anon = await new Client().init();
    await anon.post('/api/v1/auth/forgot-password', { email: user.email });
    const token = tokenFromEmail(user.email);
    const results = await Promise.all(
      Array.from({ length: 5 }, (_, i) => anon.post('/api/v1/auth/reset-password', { token, password: `ConcurrentPass${i}` })),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  });

  it('does not send reset emails to suspended accounts', async () => {
    const user = await createCustomer('NoReset');
    await prisma.user.update({ where: { id: user.id }, data: { status: 'SUSPENDED' } });
    devOutbox.length = 0;
    await (await new Client().init()).post('/api/v1/auth/forgot-password', { email: user.email }).expect(202);
    expect(devOutbox).toHaveLength(0);
  });
});

describe('account self-service', () => {
  it('lists sessions and revokes another of the user’s own sessions', async () => {
    const user = await createCustomer('Multi');
    const laptop = await new Client().init();
    await laptop.post('/api/v1/auth/login', { email: user.email, password: PASSWORD }).expect(200);
    await laptop.init();

    const list = await user.client.get('/api/v1/account/sessions');
    expect(list.body.sessions).toHaveLength(2);
    const other = list.body.sessions.find((s: { current: boolean }) => !s.current);
    await user.client.delete(`/api/v1/account/sessions/${other.id}`).expect(204);
    await laptop.get('/api/v1/auth/me').expect(401);
  });

  it('cannot revoke someone else’s session', async () => {
    const alice = await createCustomer('Alice');
    const bob = await createCustomer('Bob');
    const bobSession = await prisma.session.findFirstOrThrow({ where: { userId: bob.id, revokedAt: null } });
    await alice.client.delete(`/api/v1/account/sessions/${bobSession.id}`).expect(404);
    await bob.client.get('/api/v1/auth/me').expect(200);
  });

  it('change-password requires the current password and signs out other devices', async () => {
    const user = await createCustomer('Changer');
    const phone = await new Client().init();
    await phone.post('/api/v1/auth/login', { email: user.email, password: PASSWORD });

    await user.client.post('/api/v1/account/change-password', { currentPassword: 'nope', newPassword: 'NewSecret123' }).expect(401);
    await user.client.post('/api/v1/account/change-password', { currentPassword: PASSWORD, newPassword: 'NewSecret123' }).expect(200);

    await phone.get('/api/v1/auth/me').expect(401);
    await user.client.get('/api/v1/auth/me').expect(200);
  });
});
