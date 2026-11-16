import type { AccountStatus, AppRole } from '@prisma/client';
import type { CookieOptions, Request, Response } from 'express';
import { env, isProduction } from '../../config/env.js';
import { generateToken, hashToken } from '../../lib/crypto.js';
import { prisma, type Tx } from '../../lib/prisma.js';

// The __Host- prefix forces Secure, Path=/ and no Domain, so subdomains cannot plant or read it.
export const SESSION_COOKIE = isProduction ? '__Host-sk_session' : 'sk_session';

const ABSOLUTE_TTL_MS = env.SESSION_ABSOLUTE_TTL_HOURS * 60 * 60 * 1000;
const IDLE_TIMEOUT_MS = env.SESSION_IDLE_TIMEOUT_MINUTES * 60 * 1000;
const ACTIVITY_WRITE_INTERVAL_MS = 60 * 1000;

export type AuthContext = {
  sessionId: string;
  sessionCreatedAt: Date;
  sessionPersistent: boolean;
  user: {
    id: string;
    email: string;
    name: string;
    role: AppRole;
    status: AccountStatus;
    emailVerifiedAt: Date | null;
    mfaEnabled: boolean;
    createdAt: Date;
  };
};

function clientInfo(req: Request) {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.get('user-agent')?.slice(0, 255) ?? null,
  };
}

export async function createSession(db: Tx | typeof prisma, userId: string, req: Request, persistent: boolean): Promise<string> {
  const token = generateToken();
  await db.session.create({
    data: {
      userId,
      tokenHash: hashToken(token),
      expiresAt: new Date(Date.now() + ABSOLUTE_TTL_MS),
      persistent,
      ...clientInfo(req),
    },
  });
  return token;
}

export async function resolveSession(token: string): Promise<AuthContext | null> {
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(token) },
    include: {
      user: {
        select: { id: true, email: true, name: true, role: true, status: true, emailVerifiedAt: true, mfaEnabledAt: true, createdAt: true },
      },
    },
  });
  if (!session || session.revokedAt) return null;

  const now = Date.now();
  const idleExpired = session.lastActiveAt.getTime() + IDLE_TIMEOUT_MS < now;
  if (session.expiresAt.getTime() <= now || idleExpired) {
    await prisma.session.updateMany({ where: { id: session.id, revokedAt: null }, data: { revokedAt: new Date() } });
    return null;
  }

  if (now - session.lastActiveAt.getTime() > ACTIVITY_WRITE_INTERVAL_MS) {
    await prisma.session.update({ where: { id: session.id }, data: { lastActiveAt: new Date(now) } });
  }

  const { mfaEnabledAt, ...user } = session.user;
  return {
    sessionId: session.id,
    sessionCreatedAt: session.createdAt,
    sessionPersistent: session.persistent,
    user: { ...user, mfaEnabled: mfaEnabledAt !== null },
  };
}

const RECENT_SIGN_IN_MS = 15 * 60 * 1000;

/** Sensitive actions without a password to confirm (Google-only accounts) require a fresh sign-in. */
export function isRecentSignIn(auth: AuthContext): boolean {
  return Date.now() - auth.sessionCreatedAt.getTime() <= RECENT_SIGN_IN_MS;
}

export async function revokeSessionByToken(token: string): Promise<void> {
  await prisma.session.updateMany({ where: { tokenHash: hashToken(token), revokedAt: null }, data: { revokedAt: new Date() } });
}

export async function revokeUserSessions(
  db: Tx | typeof prisma,
  userId: string,
  options: { exceptSessionId?: string } = {},
): Promise<number> {
  const result = await db.session.updateMany({
    where: {
      userId,
      revokedAt: null,
      ...(options.exceptSessionId ? { id: { not: options.exceptSessionId } } : {}),
    },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

function baseCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: isProduction || env.COOKIE_SAMESITE === 'none',
    sameSite: env.COOKIE_SAMESITE,
    path: '/',
  };
}

/**
 * Persistent sessions survive a browser restart (until the absolute expiry). Otherwise no
 * Max-Age is sent, so the browser drops the cookie on close; the server-side idle and
 * absolute limits apply either way.
 */
export function setSessionCookie(res: Response, token: string, persistent: boolean): void {
  res.cookie(SESSION_COOKIE, token, { ...baseCookieOptions(), ...(persistent ? { maxAge: ABSOLUTE_TTL_MS } : {}) });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, baseCookieOptions());
}
