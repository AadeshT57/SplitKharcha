import { createHash } from 'node:crypto';
import type { Request, Response } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { env, isProduction } from '../../config/env.js';
import { notFound, unauthorized } from '../../common/errors.js';
import { issueCsrfToken } from '../../common/middleware/csrf.js';
import { limiters } from '../../common/middleware/rateLimit.js';
import { parseBody } from '../../common/validation.js';
import { runInBackground } from '../../lib/background.js';
import { decryptSecret, encryptSecret, generateToken, safeEqual } from '../../lib/crypto.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { emailService } from '../email/email.service.js';
import { getSettings } from '../settings/settings.service.js';
import { verifySecondFactor } from './mfa.service.js';
import { SESSION_COOKIE, createSession, revokeSessionByToken, setSessionCookie } from './session.service.js';

export const googleRouter = Router();

const AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);
const FLOW_COOKIE = 'sk_oauth';
const FLOW_TTL_MS = 10 * 60 * 1000;

export const googleEnabled = () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
const redirectUri = () => `${env.APP_URL}/api/v1/auth/google/callback`;

const flowSchema = z.object({ state: z.string(), verifier: z.string(), nonce: z.string(), next: z.string(), remember: z.boolean() });

const flowCookieOptions = {
  httpOnly: true,
  secure: isProduction,
  // Lax: the callback is a top-level navigation back from Google.
  sameSite: 'lax' as const,
  path: '/api/v1/auth/google',
};

/** Same rules as the SPA: only in-app relative paths, never protocol-relative or backslash tricks. */
function safeNext(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || raw.length > 300) return '';
  return raw.startsWith('/admin') ? '' : raw;
}

function fail(res: Response, code: string) {
  res.redirect(303, `${env.APP_URL}/login?error=${encodeURIComponent(code)}`);
}

googleRouter.get('/start', limiters.oauth, (req, res) => {
  if (!googleEnabled()) throw notFound();
  const flow = {
    state: generateToken(),
    verifier: generateToken(),
    nonce: generateToken(),
    next: safeNext(req.query['next']),
    remember: req.query['remember'] === '1',
  };
  res.cookie(FLOW_COOKIE, JSON.stringify(flow), { ...flowCookieOptions, maxAge: FLOW_TTL_MS });

  const url = new URL(AUTHORIZE_URL);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(),
    response_type: 'code',
    scope: 'openid email profile',
    state: flow.state,
    nonce: flow.nonce,
    code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  res.redirect(303, url.toString());
});

type GoogleIdentity = { sub: string; email: string; name: string };

const claimsSchema = z.object({
  iss: z.string(),
  aud: z.union([z.string(), z.array(z.string())]),
  exp: z.number(),
  sub: z.string().min(1).max(255),
  email: z.string().email(),
  email_verified: z.union([z.boolean(), z.literal('true')]),
  nonce: z.string().optional(),
  name: z.string().optional(),
});

/**
 * Exchanges the code at Google's token endpoint over TLS. Per OpenID Connect Core 3.1.3.7, an ID token
 * received directly from the token endpoint may be validated via the TLS connection instead of its signature.
 */
async function exchangeCode(code: string, verifier: string, nonce: string): Promise<GoogleIdentity | null> {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(),
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    logger.warn({ status: response.status }, 'Google token exchange failed');
    return null;
  }
  const body = (await response.json()) as { id_token?: unknown };
  if (typeof body.id_token !== 'string') return null;
  const payload = body.id_token.split('.')[1];
  if (!payload) return null;

  const parsed = claimsSchema.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
  if (!parsed.success) return null;
  const c = parsed.data;
  const audiences = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!ISSUERS.has(c.iss) || !audiences.includes(env.GOOGLE_CLIENT_ID!) || c.exp * 1000 < Date.now()) return null;
  if (!c.nonce || !safeEqual(c.nonce, nonce)) return null;
  if (c.email_verified !== true && c.email_verified !== 'true') return null;
  return { sub: c.sub, email: c.email.trim().toLowerCase(), name: (c.name ?? c.email.split('@')[0] ?? 'Friend').trim().slice(0, 80) };
}

type Resolution = { ok: true; userId: string; linked: boolean; created: boolean } | { ok: false; code: string; userId?: string };

async function resolveUser(identity: GoogleIdentity, req: Request): Promise<Resolution> {
  const existing =
    (await prisma.user.findUnique({ where: { googleSub: identity.sub } })) ?? (await prisma.user.findUnique({ where: { email: identity.email } }));

  if (existing) {
    // Administrators always sign in with password + authenticator code.
    if (existing.role === 'ADMIN') return { ok: false, code: 'google_not_allowed', userId: existing.id };
    if (existing.deletedAt || existing.status === 'SUSPENDED' || existing.status === 'DISABLED') {
      return { ok: false, code: 'account_inactive', userId: existing.id };
    }
    if (existing.googleSub && existing.googleSub !== identity.sub) return { ok: false, code: 'google_mismatch', userId: existing.id };

    const linked = existing.googleSub === null;
    if (linked || existing.status === 'PENDING_VERIFICATION') {
      await prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: existing.id },
          data: {
            googleSub: identity.sub,
            // Google has verified this address, which proves control of the inbox.
            ...(existing.status === 'PENDING_VERIFICATION' ? { status: 'ACTIVE', emailVerifiedAt: new Date() } : {}),
          },
        });
        if (linked) await audit({ action: AuditActions.GOOGLE_LINKED, actorId: existing.id, targetId: existing.id, req }, tx);
      });
    }
    return { ok: true, userId: existing.id, linked, created: false };
  }

  const settings = await getSettings();
  if (!settings.registrationEnabled) return { ok: false, code: 'registration_closed' };
  const created = await prisma.$transaction(async (tx) => {
    // Role is fixed server-side: Google sign-up can only ever create customers.
    const user = await tx.user.create({
      data: {
        name: identity.name || 'Friend',
        email: identity.email,
        googleSub: identity.sub,
        passwordHash: null,
        role: 'CUSTOMER',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      },
      select: { id: true },
    });
    await audit({ action: AuditActions.USER_REGISTERED, actorId: user.id, targetId: user.id, metadata: { method: 'google' }, req }, tx);
    return user;
  });
  return { ok: true, userId: created.id, linked: false, created: true };
}

function parseFlow(raw: string | undefined) {
  if (!raw) return null;
  try {
    const parsed = flowSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

googleRouter.get('/callback', limiters.oauth, async (req, res) => {
  if (!googleEnabled()) throw notFound();
  const rawFlow = req.cookies?.[FLOW_COOKIE] as string | undefined;
  res.clearCookie(FLOW_COOKIE, flowCookieOptions);

  const flow = parseFlow(rawFlow);
  const state = req.query['state'];
  const code = req.query['code'];
  if (!flow || typeof state !== 'string' || !safeEqual(state, flow.state)) return fail(res, 'google_state');
  if (req.query['error'] || typeof code !== 'string' || code.length > 2048) return fail(res, 'google_cancelled');

  let identity: GoogleIdentity | null;
  try {
    identity = await exchangeCode(code, flow.verifier, flow.nonce);
  } catch (err) {
    logger.warn({ err }, 'Google sign-in failed');
    identity = null;
  }
  if (!identity) return fail(res, 'google_failed');

  const result = await resolveUser(identity, req);
  if (!result.ok) {
    await audit({ action: AuditActions.GOOGLE_LOGIN_REJECTED, ...(result.userId ? { targetId: result.userId } : {}), metadata: { reason: result.code }, req });
    return fail(res, result.code);
  }

  if (result.linked) {
    runInBackground(emailService.sendGoogleLinked(identity.email), 'Notification failed');
  }

  const mfa = await prisma.user.findUniqueOrThrow({ where: { id: result.userId }, select: { mfaEnabledAt: true } });
  if (mfa.mfaEnabledAt) {
    // Google proves the first factor only; the session is issued after the authenticator step.
    const pending: PendingMfa = { userId: result.userId, remember: flow.remember, next: flow.next, exp: Date.now() + PENDING_MFA_TTL_MS };
    res.cookie(PENDING_MFA_COOKIE, encryptSecret(JSON.stringify(pending)), { ...flowCookieOptions, maxAge: PENDING_MFA_TTL_MS });
    return res.redirect(303, `${env.APP_URL}/login?mfa=google`);
  }

  await startSession(req, res, result.userId, flow.remember);
  res.redirect(303, `${env.APP_URL}${flow.next || '/app'}`);
});

const PENDING_MFA_COOKIE = 'sk_oauth_mfa';
const PENDING_MFA_TTL_MS = 5 * 60 * 1000;
const pendingMfaSchema = z.object({ userId: z.string(), remember: z.boolean(), next: z.string(), exp: z.number() });
type PendingMfa = z.infer<typeof pendingMfaSchema>;

/** The cookie is AES-GCM encrypted and authenticated, so it cannot be forged or edited to another user. */
function readPendingMfa(raw: string | undefined): PendingMfa | null {
  if (!raw) return null;
  try {
    const parsed = pendingMfaSchema.safeParse(JSON.parse(decryptSecret(raw)));
    return parsed.success && parsed.data.exp > Date.now() ? parsed.data : null;
  } catch {
    return null;
  }
}

async function startSession(req: Request, res: Response, userId: string, remember: boolean) {
  const previous = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (previous) await revokeSessionByToken(previous);
  const token = await prisma.$transaction(async (tx) => {
    const t = await createSession(tx, userId, req, remember);
    await tx.user.update({ where: { id: userId }, data: { lastLoginAt: new Date() } });
    await audit({ action: AuditActions.GOOGLE_LOGIN, actorId: userId, targetId: userId, metadata: { rememberMe: remember }, req }, tx);
    return t;
  });
  setSessionCookie(res, token, remember);
  issueCsrfToken(res);
}

const googleMfaSchema = z.object({
  totpCode: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code').optional(),
  recoveryCode: z.string().trim().min(10).max(20).optional(),
});

googleRouter.post('/mfa', limiters.loginByIp, async (req, res) => {
  const pending = readPendingMfa(req.cookies?.[PENDING_MFA_COOKIE] as string | undefined);
  if (!pending) throw unauthorized('Your Google sign-in expired. Start again.', 'MFA_SESSION_EXPIRED');
  const factor = parseBody(googleMfaSchema, req);

  const user = await prisma.user.findUnique({ where: { id: pending.userId } });
  if (!user || user.deletedAt || user.status === 'SUSPENDED' || user.status === 'DISABLED' || !user.mfaEnabledAt || !user.mfaSecretEnc) {
    res.clearCookie(PENDING_MFA_COOKIE, flowCookieOptions);
    throw unauthorized('Your Google sign-in expired. Start again.', 'MFA_SESSION_EXPIRED');
  }
  await verifySecondFactor(req, user, factor);

  res.clearCookie(PENDING_MFA_COOKIE, flowCookieOptions);
  await startSession(req, res, user.id, pending.remember);
  res.json({ next: pending.next || '/app' });
});
