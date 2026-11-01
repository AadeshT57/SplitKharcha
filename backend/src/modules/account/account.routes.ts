import type { Prisma } from '@prisma/client';
import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../../common/errors.js';
import { authOf, requireAuth } from '../../common/middleware/auth.js';
import { limiters } from '../../common/middleware/rateLimit.js';
import { nameSchema, param, parseBody, passwordSchema } from '../../common/validation.js';
import { runInBackground } from '../../lib/background.js';
import { decryptSecret, encryptSecret } from '../../lib/crypto.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { prisma } from '../../lib/prisma.js';
import { generateTotpSecret, otpauthUri, verifyTotp } from '../../lib/totp.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { acceptAnyFactor, issueRecoveryCodes, remainingRecoveryCodes } from '../auth/mfa.service.js';
import {
  type AuthContext,
  clearSessionCookie,
  createSession,
  isRecentSignIn,
  revokeUserSessions,
  setSessionCookie,
} from '../auth/session.service.js';
import { emailService } from '../email/email.service.js';
import { netBalancesForGroups } from '../finance/balances.repository.js';
import { buildAccountWorkbook } from './dataExport.js';

export const accountRouter = Router();
accountRouter.use(requireAuth);

accountRouter.get('/sessions', async (req, res) => {
  const auth = authOf(req);
  const sessions = await prisma.session.findMany({
    where: { userId: auth.user.id, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, ipAddress: true, userAgent: true, createdAt: true, lastActiveAt: true, expiresAt: true },
    orderBy: { lastActiveAt: 'desc' },
  });
  res.json({ sessions: sessions.map((s) => ({ ...s, current: s.id === auth.sessionId })) });
});

accountRouter.delete('/sessions/:sessionId', async (req, res) => {
  const auth = authOf(req);
  const sessionId = param(req, 'sessionId');
  // Scoped by userId so one user can never revoke (or detect) another user's session.
  const result = await prisma.session.updateMany({
    where: { id: sessionId, userId: auth.user.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (result.count === 0) throw notFound('Session not found');
  await audit({ action: AuditActions.SESSION_REVOKED, actorId: auth.user.id, entityType: 'session', entityId: sessionId, req });
  res.status(204).end();
});

accountRouter.post('/sessions/revoke-others', async (req, res) => {
  const auth = authOf(req);
  const count = await revokeUserSessions(prisma, auth.user.id, { exceptSessionId: auth.sessionId });
  await audit({ action: AuditActions.SESSIONS_REVOKED_ALL, actorId: auth.user.id, metadata: { count }, req });
  res.json({ revoked: count });
});

const reauthRequired = () =>
  forbidden('For your security, sign in again (less than 15 minutes ago) before doing this.', 'REAUTH_REQUIRED');

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128).optional(),
  newPassword: passwordSchema,
});

accountRouter.post('/change-password', limiters.sensitive, async (req, res) => {
  const auth = authOf(req);
  const { currentPassword, newPassword } = parseBody(changePasswordSchema, req);

  const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.user.id }, select: { passwordHash: true, email: true } });
  if (user.passwordHash) {
    if (!currentPassword || !(await verifyPassword(user.passwordHash, currentPassword))) {
      throw unauthorized('Current password is incorrect', 'INVALID_CREDENTIALS');
    }
  } else if (!isRecentSignIn(auth)) {
    // Accounts created with Google have no password to confirm, so a fresh sign-in stands in for it.
    throw reauthRequired();
  }
  const passwordHash = await hashPassword(newPassword);

  // Privilege-relevant change: revoke every session (including this one) and issue a fresh session.
  const token = await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: auth.user.id }, data: { passwordHash } });
    await revokeUserSessions(tx, auth.user.id);
    await audit({ action: AuditActions.PASSWORD_CHANGED, actorId: auth.user.id, targetId: auth.user.id, req }, tx);
    return createSession(tx, auth.user.id, req, auth.sessionPersistent);
  });

  setSessionCookie(res, token, auth.sessionPersistent);
  runInBackground(emailService.sendPasswordChanged(user.email), 'Notification failed');
  res.json({ message: user.passwordHash ? 'Password changed. Other devices have been signed out.' : 'Password set. You can now also log in with it.' });
});

// ── Two-step verification ─────────────────────────────────────────────────────

async function confirmIdentity(auth: AuthContext, password: string | undefined) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.user.id }, select: { passwordHash: true } });
  if (user.passwordHash) {
    if (!password || !(await verifyPassword(user.passwordHash, password))) {
      throw unauthorized('Password is incorrect', 'INVALID_CREDENTIALS');
    }
  } else if (!isRecentSignIn(auth)) {
    throw reauthRequired();
  }
}

const mfaRequiredFor = (auth: AuthContext) => auth.user.role === 'ADMIN' && env.ADMIN_MFA_REQUIRED;
const invalidCode = () => unauthorized('The code is invalid or was already used', 'MFA_INVALID');
const optionalPassword = z.string().min(1).max(128).optional();
const anyCode = z.string().trim().min(6, 'Enter a code').max(20);

accountRouter.get('/mfa', async (req, res) => {
  const auth = authOf(req);
  res.json({
    enabled: auth.user.mfaEnabled,
    required: mfaRequiredFor(auth),
    recoveryCodesRemaining: auth.user.mfaEnabled ? await remainingRecoveryCodes(auth.user.id) : 0,
  });
});

accountRouter.post('/mfa/setup', limiters.sensitive, async (req, res) => {
  const auth = authOf(req);
  const { password } = parseBody(z.object({ password: optionalPassword }), req);
  if (auth.user.mfaEnabled) throw conflict('MFA_ALREADY_ENABLED', 'Two-step verification is already on');
  await confirmIdentity(auth, password);

  const secret = generateTotpSecret();
  await prisma.user.update({ where: { id: auth.user.id }, data: { mfaPendingSecretEnc: encryptSecret(secret) } });
  res.json({ secret, otpauthUri: otpauthUri(secret, auth.user.email) });
});

accountRouter.post('/mfa/enable', limiters.sensitive, async (req, res) => {
  const auth = authOf(req);
  const { code } = parseBody(z.object({ code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code') }), req);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.user.id }, select: { mfaPendingSecretEnc: true, mfaEnabledAt: true } });
  if (user.mfaEnabledAt) throw conflict('MFA_ALREADY_ENABLED', 'Two-step verification is already on');
  if (!user.mfaPendingSecretEnc) throw badRequest('MFA_SETUP_EXPIRED', 'Start the setup again');

  const step = verifyTotp(decryptSecret(user.mfaPendingSecretEnc), code);
  if (step === null) throw invalidCode();

  const recoveryCodes = await prisma.$transaction(async (tx) => {
    // Conditional on the pending secret so two concurrent confirmations cannot both enrol.
    const promoted = await tx.user.updateMany({
      where: { id: auth.user.id, mfaEnabledAt: null, mfaPendingSecretEnc: user.mfaPendingSecretEnc },
      data: { mfaSecretEnc: user.mfaPendingSecretEnc, mfaPendingSecretEnc: null, mfaEnabledAt: new Date(), mfaLastUsedStep: step },
    });
    if (promoted.count !== 1) throw conflict('MFA_ALREADY_ENABLED', 'Two-step verification is already on');
    const codes = await issueRecoveryCodes(tx, auth.user.id);
    // Other devices signed in without the second step.
    await revokeUserSessions(tx, auth.user.id, { exceptSessionId: auth.sessionId });
    await audit({ action: AuditActions.MFA_ENABLED, actorId: auth.user.id, targetId: auth.user.id, req }, tx);
    return codes;
  });

  runInBackground(emailService.sendMfaChanged(auth.user.email, 'enabled'), 'Notification failed');
  res.json({ recoveryCodes });
});

async function enabledSecret(auth: AuthContext): Promise<string> {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: auth.user.id }, select: { mfaSecretEnc: true, mfaEnabledAt: true } });
  if (!user.mfaEnabledAt || !user.mfaSecretEnc) throw badRequest('MFA_NOT_ENABLED', 'Two-step verification is not on');
  return user.mfaSecretEnc;
}

accountRouter.post('/mfa/disable', limiters.sensitive, async (req, res) => {
  const auth = authOf(req);
  const { password, code } = parseBody(z.object({ password: optionalPassword, code: anyCode }), req);
  if (mfaRequiredFor(auth)) {
    throw forbidden('Administrators must keep two-step verification on', 'MFA_REQUIRED_FOR_ROLE');
  }
  const secretEnc = await enabledSecret(auth);
  await confirmIdentity(auth, password);
  if (!(await acceptAnyFactor(auth.user.id, secretEnc, code))) throw invalidCode();

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: auth.user.id },
      data: { mfaSecretEnc: null, mfaPendingSecretEnc: null, mfaEnabledAt: null, mfaLastUsedStep: null },
    });
    await tx.mfaRecoveryCode.deleteMany({ where: { userId: auth.user.id } });
    await audit({ action: AuditActions.MFA_DISABLED, actorId: auth.user.id, targetId: auth.user.id, req }, tx);
  });

  runInBackground(emailService.sendMfaChanged(auth.user.email, 'disabled'), 'Notification failed');
  res.json({ message: 'Two-step verification is off.' });
});

accountRouter.post('/mfa/recovery-codes', limiters.sensitive, async (req, res) => {
  const auth = authOf(req);
  const { code } = parseBody(z.object({ code: anyCode }), req);
  const secretEnc = await enabledSecret(auth);
  if (!(await acceptAnyFactor(auth.user.id, secretEnc, code))) throw invalidCode();

  const recoveryCodes = await prisma.$transaction(async (tx) => {
    const codes = await issueRecoveryCodes(tx, auth.user.id);
    await audit({ action: AuditActions.MFA_RECOVERY_CODES_REGENERATED, actorId: auth.user.id, targetId: auth.user.id, req }, tx);
    return codes;
  });

  runInBackground(emailService.sendMfaChanged(auth.user.email, 'codes-regenerated'), 'Notification failed');
  res.json({ recoveryCodes });
});

const profileSchema = z.object({ name: nameSchema });

accountRouter.patch('/profile', async (req, res) => {
  const auth = authOf(req);
  const { name } = parseBody(profileSchema, req);
  const user = await prisma.user.update({ where: { id: auth.user.id }, data: { name }, select: { id: true, name: true } });
  await audit({ action: AuditActions.PROFILE_UPDATED, actorId: auth.user.id, targetId: auth.user.id, req });
  res.json({ user });
});

// ── Preferences ───────────────────────────────────────────────────────────────

// NPCI virtual payment address: handle@psp.
export const upiIdSchema = z
  .string()
  .trim()
  .max(100)
  .regex(/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9.]{1,64}$/, 'Enter a UPI ID like name@okbank');

const preferencesSelect = { emailReminders: true, weeklySummary: true, upiId: true, passwordHash: true, googleSub: true } as const;

function presentPreferences(p: { emailReminders: boolean; weeklySummary: boolean; upiId: string | null; passwordHash: string | null; googleSub: string | null }) {
  return {
    emailReminders: p.emailReminders,
    weeklySummary: p.weeklySummary,
    upiId: p.upiId,
    hasPassword: p.passwordHash !== null,
    googleLinked: p.googleSub !== null,
  };
}

accountRouter.get('/preferences', async (req, res) => {
  const prefs = await prisma.user.findUniqueOrThrow({ where: { id: authOf(req).user.id }, select: preferencesSelect });
  res.json({ preferences: presentPreferences(prefs) });
});

const preferencesSchema = z
  .object({
    emailReminders: z.boolean().optional(),
    weeklySummary: z.boolean().optional(),
    upiId: z.union([upiIdSchema, z.literal('').transform(() => null), z.null()]).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'Nothing to update');

accountRouter.patch('/preferences', async (req, res) => {
  const auth = authOf(req);
  const body = parseBody(preferencesSchema, req);
  const data: Prisma.UserUpdateInput = Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined));
  const prefs = await prisma.user.update({ where: { id: auth.user.id }, data, select: preferencesSelect });
  await audit({
    action: AuditActions.PREFERENCES_UPDATED,
    actorId: auth.user.id,
    targetId: auth.user.id,
    metadata: { changed: Object.keys(body) },
    req,
  });
  res.json({ preferences: presentPreferences(prefs) });
});

// ── Data export ───────────────────────────────────────────────────────────────

accountRouter.get('/export', limiters.exports, async (req, res) => {
  const auth = authOf(req);
  const userId = auth.user.id;
  const [user, memberships, expensesPaid, splits, settlements, comments, attachments, sessions, activity] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        name: true,
        email: true,
        role: true,
        status: true,
        emailVerifiedAt: true,
        createdAt: true,
        lastLoginAt: true,
        upiId: true,
        emailReminders: true,
        weeklySummary: true,
        googleSub: true,
        passwordHash: true,
      },
    }),
    prisma.groupMember.findMany({
      where: { userId },
      select: { role: true, joinedAt: true, group: { select: { id: true, name: true, currency: true, archivedAt: true } } },
    }),
    prisma.expense.findMany({
      where: { paidById: userId },
      select: {
        description: true,
        category: true,
        amountPaise: true,
        expenseDate: true,
        createdAt: true,
        group: { select: { name: true, currency: true } },
      },
      orderBy: { expenseDate: 'asc' },
    }),
    prisma.expenseSplit.findMany({
      where: { userId },
      select: {
        sharePaise: true,
        expense: { select: { description: true, expenseDate: true, group: { select: { name: true, currency: true } } } },
      },
    }),
    prisma.settlement.findMany({
      where: { OR: [{ fromUserId: userId }, { toUserId: userId }] },
      select: {
        amountPaise: true,
        settledOn: true,
        note: true,
        method: true,
        reference: true,
        status: true,
        fromUser: { select: { name: true } },
        toUser: { select: { name: true } },
        group: { select: { name: true, currency: true } },
      },
      orderBy: { settledOn: 'asc' },
    }),
    prisma.expenseComment.findMany({ where: { authorId: userId }, select: { body: true, createdAt: true } }),
    prisma.expenseAttachment.findMany({
      where: { uploadedById: userId },
      select: { fileName: true, contentType: true, sizeBytes: true, createdAt: true },
    }),
    prisma.session.findMany({ where: { userId }, select: { createdAt: true, lastActiveAt: true, revokedAt: true, ipAddress: true, userAgent: true } }),
    prisma.auditLog.findMany({
      where: { actorId: userId },
      select: { action: true, createdAt: true, ipAddress: true },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    }),
  ]);

  const { passwordHash, googleSub, ...profile } = user;
  const workbook = await buildAccountWorkbook({
    exportedAt: new Date().toISOString(),
    profile: { ...profile, hasPassword: passwordHash !== null, googleLinked: googleSub !== null },
    groups: memberships.map((m) => ({
      name: m.group.name,
      currency: m.group.currency,
      role: m.role,
      joinedAt: m.joinedAt,
      archived: m.group.archivedAt !== null,
    })),
    expenses: expensesPaid.map((expense) => ({
      expenseDate: expense.expenseDate,
      groupName: expense.group.name,
      description: expense.description,
      category: expense.category,
      amountMinor: expense.amountPaise,
      currency: expense.group.currency,
      createdAt: expense.createdAt,
    })),
    shares: splits.map((split) => ({
      expenseDate: split.expense.expenseDate,
      groupName: split.expense.group.name,
      description: split.expense.description,
      shareMinor: split.sharePaise,
      currency: split.expense.group.currency,
    })),
    settlements: settlements.map((settlement) => ({
      settledOn: settlement.settledOn,
      groupName: settlement.group.name,
      from: settlement.fromUser.name,
      to: settlement.toUser.name,
      amountMinor: settlement.amountPaise,
      currency: settlement.group.currency,
      status: settlement.status,
      method: settlement.method,
      reference: settlement.reference,
      note: settlement.note,
    })),
    comments,
    receipts: attachments,
    sessions,
    activity,
  });

  await audit({ action: AuditActions.ACCOUNT_DATA_EXPORTED, actorId: userId, targetId: userId, req });
  const date = new Date().toISOString().slice(0, 10);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="splitkharcha-data-${date}.xlsx"`);
  res.send(workbook);
});

// ── Account deletion ──────────────────────────────────────────────────────────

const deleteSchema = z.object({
  password: z.string().min(1).max(128).optional(),
  confirm: z.literal('DELETE', { error: 'Type DELETE to confirm' }),
});

accountRouter.post('/delete', limiters.sensitive, async (req, res) => {
  const auth = authOf(req);
  const userId = auth.user.id;
  const { password } = parseBody(deleteSchema, req);
  if (auth.user.role === 'ADMIN') throw forbidden('Administrator accounts cannot be deleted from the app');

  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { passwordHash: true, email: true } });
  if (user.passwordHash) {
    if (!password || !(await verifyPassword(user.passwordHash, password))) {
      throw unauthorized('Password is incorrect', 'INVALID_CREDENTIALS');
    }
  } else if (!isRecentSignIn(auth)) {
    throw reauthRequired();
  }

  const outcome = await prisma.$transaction(async (tx) => {
    const memberships = await tx.groupMember.findMany({
      where: { userId },
      select: { role: true, group: { select: { id: true, name: true } } },
    });
    const groupIds = memberships.map((m) => m.group.id).sort();
    // Lock every group (in a stable order) so no expense or repayment can land mid-deletion.
    if (groupIds.length > 0) await tx.$queryRaw`SELECT id FROM groups WHERE id = ANY(${groupIds}::text[]) ORDER BY id FOR UPDATE`;

    const balances = await netBalancesForGroups(groupIds, tx);
    const unsettled = memberships.filter((m) => (balances.get(m.group.id)?.get(userId) ?? 0) !== 0).map((m) => m.group.name);
    if (unsettled.length > 0) {
      throw conflict('OUTSTANDING_BALANCE', `Settle up first. You still have a balance in: ${unsettled.join(', ')}.`);
    }

    const counts = await tx.groupMember.groupBy({ by: ['groupId', 'role'], where: { groupId: { in: groupIds } }, _count: { _all: true } });
    const countOf = (groupId: string, role?: 'OWNER') =>
      counts.filter((c) => c.groupId === groupId && (!role || c.role === role)).reduce((n, c) => n + c._count._all, 0);

    const soleMemberGroups = memberships.filter((m) => countOf(m.group.id) === 1).map((m) => m.group.id);
    const lastOwnerOf = memberships
      .filter((m) => m.role === 'OWNER' && countOf(m.group.id) > 1 && countOf(m.group.id, 'OWNER') === 1)
      .map((m) => m.group.name);
    if (lastOwnerOf.length > 0) {
      throw conflict('LAST_OWNER', `Make someone else an owner first in: ${lastOwnerOf.join(', ')}.`);
    }

    // Groups nobody else can see are removed; shared history stays, attributed to "Deleted user".
    await tx.group.deleteMany({ where: { id: { in: soleMemberGroups } } });
    await tx.groupMember.deleteMany({ where: { userId } });
    await tx.invitation.updateMany({ where: { invitedById: userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.passwordResetToken.deleteMany({ where: { userId } });
    await tx.emailVerificationToken.deleteMany({ where: { userId } });
    await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
    // Unconfirmed repayments could never be answered once the account is gone.
    await tx.settlement.updateMany({
      where: { status: 'PENDING', OR: [{ fromUserId: userId }, { toUserId: userId }] },
      data: { status: 'REJECTED', respondedAt: new Date(), rejectReason: 'Account deleted' },
    });
    await revokeUserSessions(tx, userId);
    await tx.user.update({
      where: { id: userId },
      data: {
        name: 'Deleted user',
        email: `deleted+${userId}@deleted.invalid`,
        passwordHash: null,
        googleSub: null,
        upiId: null,
        mfaSecretEnc: null,
        mfaPendingSecretEnc: null,
        mfaEnabledAt: null,
        mfaLastUsedStep: null,
        emailReminders: false,
        weeklySummary: false,
        status: 'DISABLED',
        deletedAt: new Date(),
      },
    });
    await audit({ action: AuditActions.ACCOUNT_DELETED, actorId: userId, targetId: userId, req }, tx);
    return { groupsDeleted: soleMemberGroups.length };
  });

  runInBackground(emailService.sendAccountDeleted(user.email), 'Notification failed');
  clearSessionCookie(res);
  res.json({ message: 'Your account has been deleted.', ...outcome });
});