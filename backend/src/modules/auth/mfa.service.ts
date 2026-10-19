import type { Request } from 'express';
import { AppError } from '../../common/errors.js';
import { decryptSecret } from '../../lib/crypto.js';
import { logger } from '../../lib/logger.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { generateRecoveryCodes, hashRecoveryCode, normalizeRecoveryCode } from '../../lib/recoveryCodes.js';
import { verifyTotp } from '../../lib/totp.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { emailService } from '../email/email.service.js';

export type SecondFactor = { totpCode?: string | undefined; recoveryCode?: string | undefined };
type MfaUser = { id: string; email: string; mfaSecretEnc: string | null };

/** Accepts each time step at most once per user, so an observed code cannot be replayed. */
export async function acceptTotp(userId: string, secretEnc: string, code: string): Promise<boolean> {
  const step = verifyTotp(decryptSecret(secretEnc), code);
  if (step === null) return false;
  const updated = await prisma.user.updateMany({
    where: { id: userId, OR: [{ mfaLastUsedStep: null }, { mfaLastUsedStep: { lt: step } }] },
    data: { mfaLastUsedStep: step },
  });
  return updated.count === 1;
}

/** Marks the code used atomically; returns the number of unused codes left, or null if it was not valid. */
async function consumeRecoveryCode(userId: string, input: string): Promise<number | null> {
  const normalized = normalizeRecoveryCode(input);
  if (!normalized) return null;
  const consumed = await prisma.mfaRecoveryCode.updateMany({
    where: { userId, codeHash: hashRecoveryCode(normalized), usedAt: null },
    data: { usedAt: new Date() },
  });
  if (consumed.count !== 1) return null;
  return prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } });
}

/** For signed-in changes to MFA itself: a 6-digit authenticator code or an unused recovery code. */
export async function acceptAnyFactor(userId: string, secretEnc: string, code: string): Promise<boolean> {
  if (/^\d{6}$/.test(code.trim())) return acceptTotp(userId, secretEnc, code.trim());
  return (await consumeRecoveryCode(userId, code)) !== null;
}

export function remainingRecoveryCodes(userId: string): Promise<number> {
  return prisma.mfaRecoveryCode.count({ where: { userId, usedAt: null } });
}

/** Replaces any previous set. The plaintext codes are returned once and never stored. */
export async function issueRecoveryCodes(tx: Tx, userId: string): Promise<string[]> {
  const codes = generateRecoveryCodes();
  await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
  await tx.mfaRecoveryCode.createMany({
    data: codes.map((code) => ({ userId, codeHash: hashRecoveryCode(normalizeRecoveryCode(code)!) })),
  });
  return codes;
}

/**
 * Second step of sign-in for an account with MFA enabled. Accepts an authenticator code or a
 * single-use recovery code; throws MFA_REQUIRED when neither was sent and MFA_INVALID when wrong.
 */
export async function verifySecondFactor(req: Request, user: MfaUser, factor: SecondFactor): Promise<'totp' | 'recovery'> {
  if (!user.mfaSecretEnc) throw new Error('verifySecondFactor called for a user without MFA');
  if (!factor.totpCode && !factor.recoveryCode) {
    throw new AppError(401, 'MFA_REQUIRED', 'Enter the 6-digit code from your authenticator app');
  }

  if (factor.recoveryCode) {
    const remaining = await consumeRecoveryCode(user.id, factor.recoveryCode);
    if (remaining === null) {
      await audit({ action: AuditActions.LOGIN_MFA_FAILED, targetId: user.id, metadata: { method: 'recovery-code' }, req });
      throw new AppError(401, 'MFA_INVALID', 'That recovery code is invalid or was already used');
    }
    await audit({ action: AuditActions.LOGIN_RECOVERY_CODE_USED, actorId: user.id, targetId: user.id, metadata: { remaining }, req });
    emailService
      .sendRecoveryCodeUsed(user.email, remaining)
      .catch((err: unknown) => logger.error({ err }, 'Recovery code notification failed'));
    return 'recovery';
  }

  if (!(await acceptTotp(user.id, user.mfaSecretEnc, factor.totpCode!))) {
    await audit({ action: AuditActions.LOGIN_MFA_FAILED, targetId: user.id, req });
    throw new AppError(401, 'MFA_INVALID', 'The authentication code is invalid or was already used');
  }
  return 'totp';
}
