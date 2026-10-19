import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { env } from '../../src/config/env.js';
import { prisma } from '../../src/lib/prisma.js';
import { currentStep, totpAt } from '../../src/lib/totp.js';
import { devOutbox } from '../../src/modules/email/email.service.js';
import { PASSWORD, Client, type TestCustomer, createAdmin, createCustomer, lastEmailTo, resetDatabase } from '../helpers.js';

beforeEach(resetDatabase);
afterAll(() => prisma.$disconnect());

/** Replay protection rejects a time step that was already accepted, so tests clear the marker first. */
async function freshCode(userId: string, secret: string) {
  await prisma.user.update({ where: { id: userId }, data: { mfaLastUsedStep: null } });
  return totpAt(secret, currentStep());
}

async function enrol(customer: TestCustomer) {
  const setup = await customer.client.post('/api/v1/account/mfa/setup', { password: PASSWORD }).expect(200);
  const secret = setup.body.secret as string;
  const enable = await customer.client.post('/api/v1/account/mfa/enable', { code: totpAt(secret, currentStep()) }).expect(200);
  return { secret, otpauthUri: setup.body.otpauthUri as string, codes: enable.body.recoveryCodes as string[] };
}

function login(email: string, extra: object = {}) {
  return new Client().init().then((c) => c.post('/api/v1/auth/login', { email, password: PASSWORD, ...extra }));
}

describe('optional two-step verification for customers', () => {
  it('enrols with a confirmed authenticator code and returns ten single-use recovery codes', async () => {
    const customer = await createCustomer('Mira Shah');
    const otherDevice = await new Client().init();
    await otherDevice.post('/api/v1/auth/login', { email: customer.email, password: PASSWORD }).expect(200);

    const before = await customer.client.get('/api/v1/account/mfa').expect(200);
    expect(before.body).toEqual({ enabled: false, required: false, recoveryCodesRemaining: 0 });

    await customer.client.post('/api/v1/account/mfa/setup', { password: 'wrong-password' }).expect(401);
    const setup = await customer.client.post('/api/v1/account/mfa/setup', { password: PASSWORD }).expect(200);
    expect(setup.body.otpauthUri).toContain('otpauth://totp/');
    const wrong = await customer.client.post('/api/v1/account/mfa/enable', { code: '000000' });
    expect(wrong.status).toBe(401);

    const enable = await customer.client
      .post('/api/v1/account/mfa/enable', { code: totpAt(setup.body.secret as string, currentStep()) })
      .expect(200);
    const codes = enable.body.recoveryCodes as string[];
    expect(codes).toHaveLength(10);
    for (const code of codes) expect(code).toMatch(/^[A-Z2-9]{5}-[A-Z2-9]{5}$/);

    const after = await customer.client.get('/api/v1/account/mfa').expect(200);
    expect(after.body).toEqual({ enabled: true, required: false, recoveryCodesRemaining: 10 });
    expect((await customer.client.get('/api/v1/auth/me').expect(200)).body.user.mfaEnabled).toBe(true);
    // Sessions that signed in without the second step are ended; this one is kept.
    await otherDevice.get('/api/v1/auth/me').expect(401);
    expect(lastEmailTo(customer.email).subject).toContain('two-step verification turned on');

    // Only keyed hashes are stored.
    const stored = await prisma.mfaRecoveryCode.findMany({ where: { userId: customer.id } });
    const compact = codes.map((c) => c.replace('-', ''));
    for (const row of stored) expect(compact.some((c) => row.codeHash.includes(c))).toBe(false);
  });

  it('then requires a code at login and accepts each recovery code exactly once', async () => {
    const customer = await createCustomer('Arjun Rao');
    const { secret, codes } = await enrol(customer);

    const missing = await login(customer.email);
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe('MFA_REQUIRED');

    expect((await login(customer.email, { totpCode: await freshCode(customer.id, secret) })).status).toBe(200);

    const sloppy = codes[0]!.toLowerCase().replace('-', ' ');
    expect((await login(customer.email, { recoveryCode: sloppy })).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: 'LOGIN_RECOVERY_CODE_USED', targetId: customer.id } })).toBe(1);
    expect(lastEmailTo(customer.email).text).toContain('9 unused codes left');

    const reused = await login(customer.email, { recoveryCode: codes[0] });
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe('MFA_INVALID');
    expect((await customer.client.get('/api/v1/account/mfa')).body.recoveryCodesRemaining).toBe(9);
  });

  it('regenerating recovery codes invalidates the old set', async () => {
    const customer = await createCustomer('Nisha Iyer');
    const { secret, codes } = await enrol(customer);

    await customer.client.post('/api/v1/account/mfa/recovery-codes', { code: '123456' }).expect(401);
    const res = await customer.client
      .post('/api/v1/account/mfa/recovery-codes', { code: await freshCode(customer.id, secret) })
      .expect(200);
    const fresh = res.body.recoveryCodes as string[];
    expect(fresh).toHaveLength(10);
    expect(fresh).not.toContain(codes[1]);

    expect((await login(customer.email, { recoveryCode: codes[1] })).status).toBe(401);
    expect((await login(customer.email, { recoveryCode: fresh[0] })).status).toBe(200);
  });

  it('turning it off needs the password and a code, and removes the recovery codes', async () => {
    const customer = await createCustomer('Kabir Das');
    const { codes } = await enrol(customer);

    await customer.client.post('/api/v1/account/mfa/disable', { password: 'nope', code: codes[0] }).expect(401);
    await customer.client.post('/api/v1/account/mfa/disable', { password: PASSWORD, code: 'AAAAA-AAAAA' }).expect(401);
    await customer.client.post('/api/v1/account/mfa/disable', { password: PASSWORD, code: codes[0] }).expect(200);

    expect(await prisma.mfaRecoveryCode.count({ where: { userId: customer.id } })).toBe(0);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: customer.id } });
    expect(user.mfaSecretEnc).toBeNull();
    expect(user.mfaEnabledAt).toBeNull();
    expect((await login(customer.email)).status).toBe(200);
  });
});

describe('administrator recovery codes', () => {
  const original = env.ADMIN_MFA_REQUIRED;
  afterEach(() => {
    env.ADMIN_MFA_REQUIRED = original;
  });

  it('an admin can create recovery codes and sign in with one, but cannot turn MFA off', async () => {
    env.ADMIN_MFA_REQUIRED = true;
    const admin = await createAdmin();
    const status = await admin.client.get('/api/v1/account/mfa').expect(200);
    expect(status.body).toEqual({ enabled: true, required: true, recoveryCodesRemaining: 0 });

    const res = await admin.client.post('/api/v1/account/mfa/recovery-codes', { code: await admin.freshCode() }).expect(200);
    const codes = res.body.recoveryCodes as string[];

    const off = await admin.client.post('/api/v1/account/mfa/disable', { password: PASSWORD, code: codes[0] });
    expect(off.status).toBe(403);
    expect(off.body.error.code).toBe('MFA_REQUIRED_FOR_ROLE');

    expect((await login(admin.email, { recoveryCode: codes[0] })).status).toBe(200);
  });
});

describe('Google sign-in (stubbed Google endpoints)', () => {
  const originalId = env.GOOGLE_CLIENT_ID;
  const originalSecret = env.GOOGLE_CLIENT_SECRET;

  beforeEach(() => {
    env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
    env.GOOGLE_CLIENT_SECRET = 'test-secret';
  });
  afterEach(() => {
    env.GOOGLE_CLIENT_ID = originalId;
    env.GOOGLE_CLIENT_SECRET = originalSecret;
    vi.unstubAllGlobals();
  });

  function stubGoogle(claims: Record<string, unknown>) {
    const fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
      expect(String(url)).toBe('https://oauth2.googleapis.com/token');
      const body = new URLSearchParams(String(init?.body));
      expect(body.get('code')).toBe('auth-code');
      expect(body.get('code_verifier')).toBeTruthy();
      const encode = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
      return new Response(JSON.stringify({ id_token: `${encode({ alg: 'RS256' })}.${encode(claims)}.sig` }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  /** Runs /start, then /callback with the state and nonce Google would echo back. */
  async function googleSignIn(client: Client, identity: { sub: string; email: string; name: string }) {
    const start = await client.get('/api/v1/auth/google/start?next=/app/groups&remember=1').expect(303);
    const authorize = new URL(start.headers['location'] as string);
    expect(authorize.origin).toBe('https://accounts.google.com');
    const state = authorize.searchParams.get('state')!;
    const nonce = authorize.searchParams.get('nonce')!;
    const fetchMock = stubGoogle({
      iss: 'https://accounts.google.com',
      aud: env.GOOGLE_CLIENT_ID,
      exp: Math.floor(Date.now() / 1000) + 300,
      email_verified: true,
      nonce,
      ...identity,
    });
    const callback = await client.get(`/api/v1/auth/google/callback?state=${encodeURIComponent(state)}&code=auth-code`).expect(303);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    return callback.headers['location'] as string;
  }

  it('creates a verified customer account and signs in', async () => {
    const client = await new Client().init();
    const location = await googleSignIn(client, { sub: 'google-sub-1', email: 'Priya@Example.com', name: 'Priya Nair' });
    expect(location).toBe(`${env.APP_URL}/app/groups`);

    const me = await client.get('/api/v1/auth/me').expect(200);
    expect(me.body.user).toMatchObject({ email: 'priya@example.com', name: 'Priya Nair', role: 'CUSTOMER', emailVerified: true });
    expect(await prisma.auditLog.count({ where: { action: 'GOOGLE_LOGIN' } })).toBe(1);
  });

  it('links to an existing password account with the same verified email', async () => {
    const customer = await createCustomer('Rohan Mehta');
    const client = await new Client().init();
    await googleSignIn(client, { sub: 'google-sub-2', email: customer.email, name: 'Rohan M' });
    const me = await client.get('/api/v1/auth/me').expect(200);
    expect(me.body.user.id).toBe(customer.id);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: customer.id } })).googleSub).toBe('google-sub-2');
    expect(lastEmailTo(customer.email).subject).toContain('Google sign-in added');
  });

  it('rejects a token whose nonce does not match the flow', async () => {
    const client = await new Client().init();
    const start = await client.get('/api/v1/auth/google/start').expect(303);
    const state = new URL(start.headers['location'] as string).searchParams.get('state')!;
    stubGoogle({ iss: 'https://accounts.google.com', aud: env.GOOGLE_CLIENT_ID, exp: Math.floor(Date.now() / 1000) + 300, email_verified: true, nonce: 'forged', sub: 'x', email: 'x@example.com' });
    const callback = await client.get(`/api/v1/auth/google/callback?state=${encodeURIComponent(state)}&code=auth-code`).expect(303);
    expect(callback.headers['location']).toBe(`${env.APP_URL}/login?error=google_failed`);
    await client.get('/api/v1/auth/me').expect(401);
  });

  it('never signs in an administrator with Google', async () => {
    const admin = await createAdmin();
    const client = await new Client().init();
    const location = await googleSignIn(client, { sub: 'google-sub-admin', email: admin.email, name: 'Admin' });
    expect(location).toBe(`${env.APP_URL}/login?error=google_not_allowed`);
    await client.get('/api/v1/auth/me').expect(401);
  });

  it('asks for the second step when the account has two-step verification on', async () => {
    const customer = await createCustomer('Sara Khan');
    const { secret } = await enrol(customer);
    const outboxBefore = devOutbox.length;

    const client = await new Client().init();
    const location = await googleSignIn(client, { sub: 'google-sub-3', email: customer.email, name: 'Sara' });
    expect(location).toBe(`${env.APP_URL}/login?mfa=google`);
    await client.get('/api/v1/auth/me').expect(401);
    expect(devOutbox.length).toBeGreaterThan(outboxBefore);

    const wrong = await client.post('/api/v1/auth/google/mfa', { totpCode: '000000' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.code).toBe('MFA_INVALID');

    const ok = await client.post('/api/v1/auth/google/mfa', { totpCode: await freshCode(customer.id, secret) }).expect(200);
    expect(ok.body.next).toBe('/app/groups');
    expect((await client.get('/api/v1/auth/me').expect(200)).body.user.id).toBe(customer.id);

    // The pending step is single-use.
    const again = await client.post('/api/v1/auth/google/mfa', { totpCode: await freshCode(customer.id, secret) });
    expect(again.body.error.code).toBe('MFA_SESSION_EXPIRED');
  });

  it('the second step cannot be completed without the pending Google sign-in', async () => {
    const client = await new Client().init();
    const res = await client.post('/api/v1/auth/google/mfa', { totpCode: '123456' });
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('MFA_SESSION_EXPIRED');
  });
});
