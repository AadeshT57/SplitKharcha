import type { Request, Response } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { AppError, badRequest, forbidden, unauthorized } from '../../common/errors.js';
import { authOf, requireAuth } from '../../common/middleware/auth.js';
import { issueCsrfToken } from '../../common/middleware/csrf.js';
import { limiters } from '../../common/middleware/rateLimit.js';
import { APP_PERMISSIONS } from '../../common/permissions.js';
import { emailSchema, nameSchema, parseBody, passwordSchema } from '../../common/validation.js';
import { decryptSecret, generateToken, hashToken } from '../../lib/crypto.js';
import { logger } from '../../lib/logger.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from '../../lib/password.js';
import { prisma } from '../../lib/prisma.js';
import { verifyTotp } from '../../lib/totp.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { emailService } from '../email/email.service.js';
import { getSettings } from '../settings/settings.service.js';
import {
  type AuthContext,
  SESSION_COOKIE,
  clearSessionCookie,
  createSession,
  revokeSessionByToken,
  revokeUserSessions,
  setSessionCookie,
} from './session.service.js';

export const authRouter = Router();

const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 20 * 60 * 1000;
const GENERIC_RESET_MESSAGE = "If an account exists for this email, you'll receive reset instructions shortly.";
const GENERIC_REGISTER_MESSAGE = 'Check your inbox to verify your email address, then log in.';

function presentUser(user: AuthContext['user']) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    status: user.status,
    emailVerified: user.emailVerifiedAt !== null,
    mfaEnabled: user.mfaEnabled,
    permissions: APP_PERMISSIONS[user.role],
  };
}

function fireAndForget(promise: Promise<unknown>) {
  promise.catch((err: unknown) => logger.error({ err }, 'Background task failed'));
}

// ── CSRF bootstrap ────────────────────────────────────────────────────────────

authRouter.get('/csrf', (_req, res) => {
  res.json({ csrfToken: issueCsrfToken(res) });
});

// ── Registration ──────────────────────────────────────────────────────────────

const registerSchema = z.object({ name: nameSchema, email: emailSchema, password: passwordSchema });

authRouter.post('/register', limiters.register, async (req, res) => {
  const { name, email, password } = parseBody(registerSchema, req);

  const settings = await getSettings();
  if (!settings.registrationEnabled) {
    throw forbidden('New registrations are temporarily closed', 'REGISTRATION_CLOSED');
  }

  // Hash before the existence check so both branches take similar time.
  const passwordHash = await hashPassword(password);
  const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });

  if (existing) {
    fireAndForget(emailService.sendRegistrationAttempt(email));
  } else {
    const token = generateToken();
    // Role is fixed server-side: public registration can only ever create customers.
    const user = await prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: { name, email, passwordHash, role: 'CUSTOMER', status: 'PENDING_VERIFICATION' },
        select: { id: true },
      });
      await tx.emailVerificationToken.create({
        data: { userId: created.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + VERIFY_TTL_MS) },
      });
      await audit({ action: AuditActions.USER_REGISTERED, actorId: created.id, targetId: created.id, req }, tx);
      return created;
    });
    logger.info({ userId: user.id }, 'User registered');
    fireAndForget(emailService.sendVerification(email, name, token));
  }

  res.status(202).json({ message: GENERIC_REGISTER_MESSAGE });
});

// ── Login / logout / me ───────────────────────────────────────────────────────

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  totpCode: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code').optional(),
  rememberMe: z.boolean().default(false),
});

const invalidCredentials = () => unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');

async function verifyAdminMfa(
  req: Request,
  user: { id: string; mfaSecretEnc: string | null; mfaEnabledAt: Date | null },
  totpCode: string | undefined,
) {
  if (!user.mfaEnabledAt || !user.mfaSecretEnc) {
    if (env.ADMIN_MFA_REQUIRED) {
      throw forbidden('Administrator MFA is not configured. Run the bootstrap command to enrol.', 'MFA_SETUP_REQUIRED');
    }
    return;
  }
  if (!totpCode) throw new AppError(401, 'MFA_REQUIRED', 'Enter the 6-digit code from your authenticator app');

  const step = verifyTotp(decryptSecret(user.mfaSecretEnc), totpCode);
  // Conditional update rejects replay of a code that was already accepted.
  const accepted =
    step !== null &&
    (
      await prisma.user.updateMany({
        where: { id: user.id, OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: step } }] },
        data: { mfaLastUsedStep: step },
      })
    ).count === 1;

  if (!accepted) {
    await audit({ action: AuditActions.LOGIN_MFA_FAILED, targetId: user.id, req });
    throw new AppError(401, 'MFA_INVALID', 'The authentication code is invalid or was already used');
  }
}

authRouter.post('/login', limiters.loginByIp, limiters.loginByEmail, async (req, res) => {
  const { email, password, totpCode, rememberMe } = parseBody(loginSchema, req);

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    await verifyAgainstDummy(password);
    throw invalidCredentials();
  }
  if (!(await verifyPassword(user.passwordHash, password))) {
    await audit({ action: AuditActions.LOGIN_FAILED, targetId: user.id, req });
    throw invalidCredentials();
  }
  if (user.status === 'SUSPENDED' || user.status === 'DISABLED') {
    throw forbidden('This account is not active. Contact support if you believe this is a mistake.', 'ACCOUNT_INACTIVE');
  }
  if (user.role === 'ADMIN') {
    await verifyAdminMfa(req, user, totpCode);
  }

  // Rotate: any session presented with this request is revoked and a fresh one issued.
  const previous = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (previous) await revokeSessionByToken(previous);

  const token = await prisma.$transaction(async (tx) => {
    const t = await createSession(tx, user.id, req, rememberMe);
    await tx.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
    await audit({ action: AuditActions.LOGIN_SUCCEEDED, actorId: user.id, targetId: user.id, metadata: { rememberMe }, req }, tx);
    return t;
  });

  setSessionCookie(res, token, rememberMe);
  issueCsrfToken(res);
  res.json({
    user: presentUser({ ...user, mfaEnabled: user.mfaEnabledAt !== null }),
  });
});

authRouter.post('/logout', async (req, res) => {
  const token = req.cookies?.[SESSION_COOKIE] as string | undefined;
  if (token) await revokeSessionByToken(token);
  if (req.auth) await audit({ action: AuditActions.LOGOUT, actorId: req.auth.user.id, req });
  clearSessionCookie(res);
  res.status(204).end();
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: presentUser(authOf(req).user) });
});

// ── Email verification ────────────────────────────────────────────────────────

const tokenSchema = z.object({ token: z.string().min(20).max(200) });

authRouter.post('/verify-email', limiters.tokenConsume, async (req, res) => {
  const { token } = parseBody(tokenSchema, req);
  const tokenHash = hashToken(token);

  const verifiedUserId = await prisma.$transaction(async (tx) => {
    const record = await tx.emailVerificationToken.findUnique({ where: { tokenHash } });
    if (!record) return null;
    const consumed = await tx.emailVerificationToken.updateMany({
      where: { id: record.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (consumed.count !== 1) return null;

    await tx.user.updateMany({
      where: { id: record.userId, emailVerifiedAt: null },
      data: { emailVerifiedAt: new Date() },
    });
    // Only pending accounts become active; verification must never lift a suspension.
    await tx.user.updateMany({
      where: { id: record.userId, status: 'PENDING_VERIFICATION' },
      data: { status: 'ACTIVE' },
    });
    await audit({ action: AuditActions.EMAIL_VERIFIED, actorId: record.userId, targetId: record.userId, req }, tx);
    return record.userId;
  });

  if (!verifiedUserId) {
    throw badRequest('INVALID_OR_EXPIRED_TOKEN', 'This verification link is invalid, expired or already used.');
  }
  res.json({ message: 'Email verified. You can now use SpendCircle.' });
});

authRouter.post('/resend-verification', limiters.recoveryByIp, requireAuth, async (req, res) => {
  const { user } = authOf(req);
  if (user.status === 'PENDING_VERIFICATION') {
    const token = generateToken();
    await prisma.$transaction([
      prisma.emailVerificationToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } }),
      prisma.emailVerificationToken.create({
        data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + VERIFY_TTL_MS) },
      }),
    ]);
    fireAndForget(emailService.sendVerification(user.email, user.name, token));
  }
  res.status(202).json({ message: 'If your email is still unverified, a new link is on its way.' });
});

// ── Password recovery ─────────────────────────────────────────────────────────

const forgotSchema = z.object({ email: emailSchema });

authRouter.post('/forgot-password', limiters.recoveryByIp, limiters.recoveryByEmail, async (req, res) => {
  const { email } = parseBody(forgotSchema, req);
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, status: true } });

  if (user && (user.status === 'ACTIVE' || user.status === 'PENDING_VERIFICATION')) {
    const token = generateToken();
    await prisma.$transaction(async (tx) => {
      // Only the newest link stays valid.
      await tx.passwordResetToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
      await tx.passwordResetToken.create({
        data: { userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + RESET_TTL_MS) },
      });
      await audit({ action: AuditActions.PASSWORD_RESET_REQUESTED, targetId: user.id, req }, tx);
    });
    // Not awaited: SMTP latency must not reveal whether the account exists.
    fireAndForget(emailService.sendPasswordReset(email, token));
  }

  res.status(202).json({ message: GENERIC_RESET_MESSAGE });
});

const resetSchema = z.object({ token: z.string().min(20).max(200), password: passwordSchema });

authRouter.post('/reset-password', limiters.tokenConsume, async (req: Request, res: Response) => {
  const { token, password } = parseBody(resetSchema, req);
  const passwordHash = await hashPassword(password);

  const result = await prisma.$transaction(async (tx) => {
    const record = await tx.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(token) },
      include: { user: { select: { id: true, email: true, status: true } } },
    });
    if (!record) return { ok: false as const, reason: 'invalid' as const };
    if (record.usedAt) return { ok: false as const, reason: 'used' as const };
    if (record.expiresAt <= new Date()) return { ok: false as const, reason: 'expired' as const };

    // Atomic single-use consumption: concurrent requests with the same token cannot both succeed.
    const consumed = await tx.passwordResetToken.updateMany({
      where: { id: record.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (consumed.count !== 1) return { ok: false as const, reason: 'used' as const };
    if (record.user.status === 'SUSPENDED' || record.user.status === 'DISABLED') {
      return { ok: false as const, reason: 'invalid' as const };
    }

    await tx.user.update({
      where: { id: record.userId },
      data: {
        passwordHash,
        // Completing a reset proves control of the inbox.
        ...(record.user.status === 'PENDING_VERIFICATION' ? { status: 'ACTIVE', emailVerifiedAt: new Date() } : {}),
      },
    });
    await tx.passwordResetToken.updateMany({ where: { userId: record.userId, usedAt: null }, data: { usedAt: new Date() } });
    const revoked = await revokeUserSessions(tx, record.userId);
    await audit(
      { action: AuditActions.PASSWORD_RESET_COMPLETED, actorId: record.userId, targetId: record.userId, metadata: { sessionsRevoked: revoked }, req },
      tx,
    );
    return { ok: true as const, email: record.user.email };
  });

  if (!result.ok) {
    const messages = {
      invalid: 'This reset link is invalid. Request a new one.',
      used: 'This reset link has already been used. Request a new one if needed.',
      expired: 'This reset link has expired. Request a new one.',
    } as const;
    const codes = { invalid: 'INVALID_TOKEN', used: 'TOKEN_USED', expired: 'TOKEN_EXPIRED' } as const;
    throw badRequest(codes[result.reason], messages[result.reason]);
  }

  fireAndForget(emailService.sendPasswordChanged(result.email));
  clearSessionCookie(res);
  res.json({ message: 'Your password has been reset. Please log in with your new password.' });
});
