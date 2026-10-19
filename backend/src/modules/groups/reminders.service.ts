import type { Request } from 'express';
import { z } from 'zod';
import { AppError, badRequest, notFound } from '../../common/errors.js';
import { authOf, membershipOf } from '../../common/middleware/auth.js';
import { idParam } from '../../common/validation.js';
import { logger } from '../../lib/logger.js';
import { prisma } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { emailService } from '../email/email.service.js';
import { simplifyDebts } from '../finance/balances.js';
import { netBalancesForGroup } from '../finance/balances.repository.js';

export const reminderSchema = z.object({ userId: idParam });

export const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

type ReminderResult = { sent: boolean; reason?: 'OPTED_OUT' };

/**
 * Emails a member who owes the caller money, at most once a day per person per group.
 * The amount is the caller's suggested repayment from that member, computed server-side.
 */
export async function sendPaymentReminder(req: Request, debtorId: string): Promise<ReminderResult> {
  const auth = authOf(req);
  const { groupId, currency } = membershipOf(req);
  if (debtorId === auth.user.id) throw badRequest('INVALID_REMINDER', 'You cannot remind yourself');

  const debtor = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId: debtorId } },
    select: { user: { select: { id: true, name: true, email: true, status: true, emailReminders: true } }, group: { select: { name: true } } },
  });
  if (!debtor) throw notFound('Member not found');

  const transfer = simplifyDebts(await netBalancesForGroup(groupId)).find(
    (t) => t.fromUserId === debtorId && t.toUserId === auth.user.id,
  );
  if (!transfer) throw badRequest('NOTHING_OWED', `${debtor.user.name} does not owe you anything in this group`);

  const awaitingYou = await prisma.settlement.count({
    where: { groupId, fromUserId: debtorId, toUserId: auth.user.id, status: 'PENDING' },
  });
  if (awaitingYou > 0) {
    throw badRequest(
      'REPAYMENT_AWAITING_YOU',
      `${debtor.user.name} has recorded a repayment to you. Confirm or reject it before sending a reminder.`,
    );
  }

  if (!debtor.user.emailReminders || debtor.user.status !== 'ACTIVE') return { sent: false, reason: 'OPTED_OUT' };

  const recent = await prisma.paymentReminder.findFirst({
    where: { groupId, fromUserId: auth.user.id, toUserId: debtorId, createdAt: { gt: new Date(Date.now() - REMINDER_COOLDOWN_MS) } },
    select: { id: true },
  });
  if (recent) throw new AppError(429, 'REMINDER_TOO_SOON', `You already reminded ${debtor.user.name} in the last 24 hours`);

  await prisma.$transaction(async (tx) => {
    await tx.paymentReminder.create({ data: { groupId, fromUserId: auth.user.id, toUserId: debtorId, amountPaise: transfer.amountPaise } });
    await audit({ action: AuditActions.REMINDER_SENT, actorId: auth.user.id, targetId: debtorId, entityType: 'group', entityId: groupId, req }, tx);
  });
  emailService
    .sendPaymentReminder(debtor.user.email, {
      debtorName: debtor.user.name,
      creditorName: auth.user.name,
      groupName: debtor.group.name,
      groupId,
      amountMinor: transfer.amountPaise,
      currency,
    })
    .catch((err: unknown) => logger.error({ err }, 'Reminder email failed'));
  return { sent: true };
}
