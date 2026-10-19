import { CookieAccessInfo } from 'cookiejar';
import request from 'supertest';
import type { Test } from 'supertest';
import type TestAgent from 'supertest/lib/agent.js';
import { createApp } from '../src/app.js';
import { encryptSecret } from '../src/lib/crypto.js';
import { hashPassword } from '../src/lib/password.js';
import { prisma } from '../src/lib/prisma.js';
import { currentStep, generateTotpSecret, totpAt } from '../src/lib/totp.js';
import { devOutbox } from '../src/modules/email/email.service.js';

export const app = createApp();
export const PASSWORD = 'CorrectHorse42';

export async function resetDatabase() {
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE audit_logs, security_alerts, payment_reminders, expense_comments, expense_attachments,
      recurring_expenses, invitations, settlements, expense_splits, expenses, group_members, groups,
      email_verification_tokens, password_reset_tokens, mfa_recovery_codes, sessions, platform_settings, users CASCADE`);
  devOutbox.length = 0;
}

/** Cookie-keeping client that sends the CSRF header on unsafe requests, like the SPA does. */
export class Client {
  readonly agent: TestAgent;
  private csrf: string | null = null;

  constructor() {
    this.agent = request.agent(app);
  }

  async init(): Promise<this> {
    const res = await this.agent.get('/api/v1/auth/csrf');
    this.csrf = res.body.csrfToken as string;
    return this;
  }

  get(url: string): Test {
    return this.agent.get(url);
  }
  post(url: string, body?: object): Test {
    return this.withCsrf(this.agent.post(url)).send(body ?? {});
  }
  upload(url: string, contentType: string, data: Buffer, fileName?: string): Test {
    const test = this.withCsrf(this.agent.post(url)).set('Content-Type', contentType);
    return (fileName ? test.set('X-File-Name', encodeURIComponent(fileName)) : test).send(data);
  }
  put(url: string, body?: object): Test {
    return this.withCsrf(this.agent.put(url)).send(body ?? {});
  }
  patch(url: string, body?: object): Test {
    return this.withCsrf(this.agent.patch(url)).send(body ?? {});
  }
  delete(url: string): Test {
    return this.withCsrf(this.agent.delete(url));
  }

  /** Reads the current CSRF cookie from the jar, as the browser SPA does (login rotates it). */
  private currentCsrf(): string | null {
    const jar = (this.agent as unknown as { jar: { getCookies: (info: unknown) => Array<{ name: string; value: string }> } }).jar;
    const all = jar.getCookies(CookieAccessInfo.All);
    return all.find((c) => c.name === 'sc_csrf')?.value ?? this.csrf;
  }

  private withCsrf(test: Test): Test {
    const token = this.currentCsrf();
    if (!token) throw new Error('Call init() first');
    return test.set('X-CSRF-Token', token);
  }
}

export function lastEmailTo(email: string) {
  const message = [...devOutbox].reverse().find((m) => m.to === email);
  if (!message) throw new Error(`No email sent to ${email}`);
  return message;
}

export function tokenFromEmail(email: string): string {
  const match = /token=([A-Za-z0-9_\-%]+)/.exec(lastEmailTo(email).text);
  if (!match?.[1]) throw new Error('No token link in email');
  return decodeURIComponent(match[1]);
}

let counter = 0;
export function uniqueEmail(prefix = 'user') {
  counter += 1;
  return `${prefix}${counter}.${Date.now()}@example.com`;
}

export type TestCustomer = { client: Client; id: string; email: string; name: string };

/** Full public flow: register → verify email → log in. */
export async function createCustomer(name = 'Test User', options: { verify?: boolean } = {}): Promise<TestCustomer> {
  const email = uniqueEmail(name.split(' ')[0]!.toLowerCase());
  const client = await new Client().init();
  const reg = await client.post('/api/v1/auth/register', { name, email, password: PASSWORD });
  if (reg.status !== 202) throw new Error(`register failed: ${reg.status} ${JSON.stringify(reg.body)}`);

  if (options.verify !== false) {
    const verify = await client.post('/api/v1/auth/verify-email', { token: tokenFromEmail(email) });
    if (verify.status !== 200) throw new Error(`verify failed: ${verify.status}`);
  }
  const login = await client.post('/api/v1/auth/login', { email, password: PASSWORD });
  if (login.status !== 200) throw new Error(`login failed: ${login.status} ${JSON.stringify(login.body)}`);
  await client.init();
  return { client, id: login.body.user.id as string, email, name };
}

export type TestAdmin = TestCustomer & { totpSecret: string; freshCode: () => Promise<string> };

export async function createAdmin(name = 'Admin User'): Promise<TestAdmin> {
  const email = uniqueEmail('admin');
  const totpSecret = generateTotpSecret();
  const user = await prisma.user.create({
    data: {
      email,
      name,
      passwordHash: await hashPassword(PASSWORD),
      role: 'ADMIN',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      mfaSecretEnc: encryptSecret(totpSecret),
      mfaEnabledAt: new Date(),
    },
  });
  // Replay protection rejects reusing a time step, so tests clear the marker before each login.
  const freshCode = async () => {
    await prisma.user.update({ where: { id: user.id }, data: { mfaLastUsedStep: null } });
    return totpAt(totpSecret, currentStep());
  };
  const client = await new Client().init();
  const login = await client.post('/api/v1/auth/login', { email, password: PASSWORD, totpCode: await freshCode() });
  if (login.status !== 200) throw new Error(`admin login failed: ${login.status} ${JSON.stringify(login.body)}`);
  await client.init();
  return { client, id: user.id, email, name, totpSecret, freshCode };
}

export async function createGroup(owner: TestCustomer, name = 'Trip', members: TestCustomer[] = []) {
  const res = await owner.client.post('/api/v1/groups', { name });
  if (res.status !== 201) throw new Error(`group create failed: ${res.status}`);
  const groupId = res.body.group.id as string;
  for (const m of members) {
    const add = await owner.client.post(`/api/v1/groups/${groupId}/members`, { email: m.email });
    if (add.status !== 201) throw new Error(`add member failed: ${add.status} ${JSON.stringify(add.body)}`);
  }
  return groupId;
}

export function equalExpense(paidById: string, participantIds: string[], amountPaise: number, description = 'Expense') {
  return { description, amountPaise, paidById, expenseDate: '2026-09-12', category: 'FOOD', split: { type: 'EQUAL', participantIds } };
}
