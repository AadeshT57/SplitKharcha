import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { AppError, badRequest, conflict, forbidden, notFound } from '../../common/errors.js';
import { authOf, membershipOf, requireGroupPermission, requireWritableGroup } from '../../common/middleware/auth.js';
import { groupRoleHasPermission } from '../../common/permissions.js';
import {
  amountPaiseSchema,
  idParam,
  isoDateSchema,
  paginationSchema,
  param,
  parseBody,
  parseQuery,
  readIdempotencyKey,
} from '../../common/validation.js';
import { runInBackground } from '../../lib/background.js';
import { prisma } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { emailService } from '../email/email.service.js';
import { netBalancesForGroup } from '../finance/balances.repository.js';
import { assertActiveMembers, lockWritableGroup } from '../groups/groupLock.js';

export const settlementsRouter = Router({ mergeParams: true });

const settlementInclude = {
  fromUser: { select: { id: true, name: true } },
  toUser: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  respondedBy: { select: { id: true, name: true } },
} satisfies Prisma.SettlementInclude;

type SettlementWithRelations = Prisma.SettlementGetPayload<{ include: typeof settlementInclude }>;

const ASK_TO_CONFIRM_INTERVAL_MS = 24 * 60 * 60 * 1000;

/** The recipient is emailed on creation, so the first nudge waits a full interval too. */
function nextAskToConfirmAt(s: { createdAt: Date; confirmationRequestedAt: Date | null }) {
  return new Date((s.confirmationRequestedAt ?? s.createdAt).getTime() + ASK_TO_CONFIRM_INTERVAL_MS);
}

/**
 * A confirmed repayment is final: removing it would undo the recipient's decision, so only the
 * payer (who is the one it credits) may withdraw it. Unconfirmed ones don't affect balances.
 */
function mayDelete(
  s: { status: string; fromUserId: string; createdById: string },
  userId: string,
  role: Parameters<typeof groupRoleHasPermission>[0],
) {
  if (s.status === 'CONFIRMED') return s.fromUserId === userId;
  return s.createdById === userId || groupRoleHasPermission(role, 'settlement.manageAny');
}

function present(req: Request, s: SettlementWithRelations) {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const awaitingRecipient = !membership.archived && s.status === 'PENDING';
  return {
    id: s.id,
    groupId: s.groupId,
    fromUser: s.fromUser,
    toUser: s.toUser,
    amountPaise: s.amountPaise,
    settledOn: s.settledOn.toISOString().slice(0, 10),
    method: s.method,
    note: s.note,
    reference: s.reference,
    status: s.status,
    respondedAt: s.respondedAt,
    respondedBy: s.respondedBy,
    rejectReason: s.rejectReason,
    createdBy: s.createdBy,
    createdAt: s.createdAt,
    // Only the person who received the money can say whether it arrived.
    canRespond: awaitingRecipient && s.toUserId === auth.user.id,
    canAskToConfirm: awaitingRecipient && (s.fromUserId === auth.user.id || s.createdById === auth.user.id),
    askToConfirmAfter: s.status === 'PENDING' ? nextAskToConfirmAt(s) : null,
    canDelete: !membership.archived && mayDelete(s, auth.user.id, membership.role),
  };
}

function fireAndForget(promise: Promise<unknown>) {
  runInBackground(promise, 'Repayment notification failed');
}

settlementsRouter.get('/', async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const q = parseQuery(paginationSchema, req);
  const [items, total, awaitingYou] = await Promise.all([
    prisma.settlement.findMany({
      where: { groupId },
      include: settlementInclude,
      orderBy: [{ settledOn: 'desc' }, { createdAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.settlement.count({ where: { groupId } }),
    prisma.settlement.count({ where: { groupId, toUserId: auth.user.id, status: 'PENDING' } }),
  ]);
  res.json({
    settlements: items.map((s) => present(req, s)),
    awaitingYou,
    pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) },
  });
});

const referenceSchema = z
  .string()
  .trim()
  .max(35)
  .regex(/^[A-Za-z0-9-]*$/, 'Use only letters, numbers and hyphens')
  .transform((v) => v || undefined);

export const PAYMENT_METHODS = ['CASH', 'UPI', 'BANK_TRANSFER', 'CARD', 'OTHER'] as const;

const settlementBodySchema = z
  .object({
    fromUserId: idParam,
    toUserId: idParam,
    amountPaise: amountPaiseSchema,
    settledOn: isoDateSchema,
    method: z.enum(PAYMENT_METHODS).default('OTHER'),
    note: z.string().trim().max(280).optional(),
    reference: referenceSchema.optional(),
    // Set after the caller has seen and accepted duplicate / overpayment warnings.
    acknowledgeWarnings: z.boolean().default(false),
    expenseId: idParam.optional(),
  })
  .refine((v) => v.fromUserId !== v.toUserId, { message: 'Payer and recipient must be different people', path: ['toUserId'] })
  .superRefine((v, ctx) => {
    if (!v.reference) return;
    if (v.method === 'CASH') {
      ctx.addIssue({ code: 'custom', path: ['reference'], message: 'Cash payments do not have a transaction reference' });
    } else if (v.method === 'UPI' && !/^\d{12}$/.test(v.reference)) {
      ctx.addIssue({ code: 'custom', path: ['reference'], message: 'A UPI transaction ID (UTR) is exactly 12 digits' });
    } else if (v.reference.length < 4) {
      ctx.addIssue({ code: 'custom', path: ['reference'], message: 'A reference is at least 4 characters' });
    }
  });

type Db = Prisma.TransactionClient;

type RepaymentWarning =
  | { code: 'DUPLICATE_PENDING'; settlementId: string; createdByName: string }
  | { code: 'OVERPAYMENT'; outstandingPaise: number };

/**
 * Soft checks that catch the common "paid twice" mistakes. Pending repayments count as
 * already on their way, so a second record of the same cash handover is flagged.
 */
async function repaymentWarnings(
  tx: Db,
  groupId: string,
  body: { fromUserId: string; toUserId: string; amountPaise: number },
): Promise<RepaymentWarning[]> {
  const warnings: RepaymentWarning[] = [];
  const [net, pending] = await Promise.all([
    netBalancesForGroup(groupId, tx),
    tx.settlement.findMany({
      where: { groupId, status: 'PENDING' },
      select: { id: true, fromUserId: true, toUserId: true, amountPaise: true, createdBy: { select: { name: true } } },
    }),
  ]);

  const duplicate = pending.find(
    (p) => p.fromUserId === body.fromUserId && p.toUserId === body.toUserId && p.amountPaise === body.amountPaise,
  );
  if (duplicate) warnings.push({ code: 'DUPLICATE_PENDING', settlementId: duplicate.id, createdByName: duplicate.createdBy.name });

  const sum = (rows: typeof pending) => rows.reduce((total, p) => total + p.amountPaise, 0);
  const payerOwes = -(net.get(body.fromUserId) ?? 0) - sum(pending.filter((p) => p.fromUserId === body.fromUserId));
  const recipientIsOwed = (net.get(body.toUserId) ?? 0) - sum(pending.filter((p) => p.toUserId === body.toUserId));
  const outstandingPaise = Math.max(0, Math.min(payerOwes, recipientIsOwed));
  if (body.amountPaise > outstandingPaise) warnings.push({ code: 'OVERPAYMENT', outstandingPaise });

  return warnings;
}

/** A UTR or bank reference identifies one transfer, so it can't settle two repayments between the same people. */
async function assertReferenceUnused(tx: Db, body: { fromUserId: string; toUserId: string; reference?: string | undefined }) {
  if (!body.reference) return;
  const reused = await tx.settlement.findFirst({
    where: {
      fromUserId: body.fromUserId,
      toUserId: body.toUserId,
      reference: { equals: body.reference, mode: 'insensitive' },
      status: { not: 'REJECTED' },
    },
    select: { id: true },
  });
  if (reused) {
    throw new AppError(400, 'VALIDATION_ERROR', 'This reference is already used', [
      { path: 'reference', message: 'This transaction reference is already recorded for another repayment' },
    ]);
  }
}

settlementsRouter.post('/', requireGroupPermission('settlement.create'), requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const body = parseBody(settlementBodySchema, req);
  const idempotencyKey = readIdempotencyKey(req);

  const involvesCaller = body.fromUserId === auth.user.id || body.toUserId === auth.user.id;
  if (!involvesCaller && !groupRoleHasPermission(membership.role, 'settlement.recordForOthers')) {
    throw forbidden('You can only record repayments you made or received');
  }
  // A repayment changes balances only once the recipient vouches for it.
  const recordedByRecipient = body.toUserId === auth.user.id;

  const findExisting = () =>
    idempotencyKey
      ? prisma.settlement.findUnique({
          where: { groupId_createdById_idempotencyKey: { groupId: membership.groupId, createdById: auth.user.id, idempotencyKey } },
          include: settlementInclude,
        })
      : Promise.resolve(null);

  const replay = await findExisting();
  if (replay) {
    res.setHeader('Idempotent-Replayed', 'true');
    res.status(200).json({ settlement: present(req, replay) });
    return;
  }

  let settlement: SettlementWithRelations;
  try {
    settlement = await prisma.$transaction(async (tx) => {
      await lockWritableGroup(tx, membership.groupId);
      await assertActiveMembers(tx, membership.groupId, [body.fromUserId, body.toUserId]);
      if (body.expenseId) {
        const bill = await tx.expense.findFirst({ where: { id: body.expenseId, groupId: membership.groupId, state: 'POSTED' }, select: { id: true } });
        if (!bill) throw badRequest('EXPENSE_NOT_FOUND', 'That expense is not in this group');
      }
      await assertReferenceUnused(tx, body);
      if (!body.acknowledgeWarnings) {
        const warnings = await repaymentWarnings(tx, membership.groupId, body);
        if (warnings.length > 0) {
          throw new AppError(409, 'REPAYMENT_NEEDS_REVIEW', 'Please review this repayment before recording it', { warnings });
        }
      }
      const now = new Date();
      const created = await tx.settlement.create({
        data: {
          groupId: membership.groupId,
          fromUserId: body.fromUserId,
          toUserId: body.toUserId,
          amountPaise: body.amountPaise,
          settledOn: new Date(body.settledOn),
          method: body.method,
          note: body.note || null,
          reference: body.reference ?? null,
          expenseId: body.expenseId ?? null,
          status: recordedByRecipient ? 'CONFIRMED' : 'PENDING',
          ...(recordedByRecipient ? { respondedAt: now, respondedById: auth.user.id } : {}),
          createdById: auth.user.id,
          idempotencyKey,
        },
        include: settlementInclude,
      });
      await audit(
        {
          action: AuditActions.SETTLEMENT_RECORDED,
          actorId: auth.user.id,
          entityType: 'settlement',
          entityId: created.id,
          metadata: {
            groupId: membership.groupId,
            status: created.status,
            method: created.method,
            ...(body.acknowledgeWarnings ? { warningsAcknowledged: true } : {}),
          },
          req,
        },
        tx,
      );
      return created;
    });
  } catch (err) {
    if (idempotencyKey && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const existing = await findExisting();
      if (!existing) throw badRequest('IDEMPOTENCY_CONFLICT', 'Retry the request');
      res.setHeader('Idempotent-Replayed', 'true');
      res.status(200).json({ settlement: present(req, existing) });
      return;
    }
    throw err;
  }

  if (settlement.status === 'PENDING') fireAndForget(emailRecipientToConfirm(settlement, false));
  res.status(201).json({ settlement: present(req, settlement) });
});

async function emailRecipientToConfirm(settlement: SettlementWithRelations, reminder: boolean) {
  const [group, recipient] = await Promise.all([
    prisma.group.findUniqueOrThrow({ where: { id: settlement.groupId }, select: { name: true, currency: true } }),
    prisma.user.findUniqueOrThrow({ where: { id: settlement.toUserId }, select: { email: true, name: true } }),
  ]);
  return emailService.sendRepaymentToConfirm(recipient.email, {
    recipientName: recipient.name,
    payerName: settlement.fromUser.name,
    groupName: group.name,
    groupId: settlement.groupId,
    amountMinor: settlement.amountPaise,
    currency: group.currency,
    method: settlement.method,
    settledOn: settlement.settledOn.toISOString().slice(0, 10),
    reference: settlement.reference,
    reminder,
  });
}

/** Nudge only: a repayment is never confirmed on the recipient's behalf, however long it waits. */
settlementsRouter.post('/:settlementId/ask-to-confirm', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const settlementId = param(req, 'settlementId');

  const settlement = await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, membership.groupId);
    const existing = await tx.settlement.findFirst({ where: { id: settlementId, groupId: membership.groupId } });
    if (!existing) throw notFound('Repayment not found');
    if (existing.fromUserId !== auth.user.id && existing.createdById !== auth.user.id) {
      throw forbidden('Only the payer or the person who recorded this repayment can ask for confirmation');
    }
    if (existing.status !== 'PENDING') throw conflict('ALREADY_RESPONDED', 'This repayment has already been confirmed or rejected');
    const now = new Date();
    const nextAt = nextAskToConfirmAt(existing);
    if (nextAt > now) {
      throw new AppError(429, 'ASK_TO_CONFIRM_TOO_SOON', 'You can ask again once a day', { retryAt: nextAt.toISOString() });
    }
    await tx.settlement.update({ where: { id: existing.id }, data: { confirmationRequestedAt: now } });
    await audit(
      {
        action: AuditActions.SETTLEMENT_CONFIRMATION_REQUESTED,
        actorId: auth.user.id,
        targetId: existing.toUserId,
        entityType: 'settlement',
        entityId: existing.id,
        metadata: { groupId: membership.groupId },
        req,
      },
      tx,
    );
    return tx.settlement.findUniqueOrThrow({ where: { id: existing.id }, include: settlementInclude });
  });

  fireAndForget(emailRecipientToConfirm(settlement, true));
  res.json({ settlement: present(req, settlement) });
});

const rejectSchema = z.object({ reason: z.string().trim().max(280).optional() });

async function respond(req: Request, decision: 'CONFIRMED' | 'REJECTED', reason: string | null) {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const settlementId = param(req, 'settlementId');

  return prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, membership.groupId);
    const existing = await tx.settlement.findFirst({ where: { id: settlementId, groupId: membership.groupId } });
    if (!existing) throw notFound('Repayment not found');
    if (existing.toUserId !== auth.user.id) throw forbidden('Only the person who received this repayment can confirm or reject it');
    if (existing.status !== 'PENDING') throw conflict('ALREADY_RESPONDED', 'This repayment has already been confirmed or rejected');
    if (decision === 'CONFIRMED') await assertActiveMembers(tx, membership.groupId, [existing.fromUserId, existing.toUserId]);

    const updated = await tx.settlement.updateMany({
      where: { id: existing.id, status: 'PENDING' },
      data: { status: decision, respondedAt: new Date(), respondedById: auth.user.id, rejectReason: reason },
    });
    if (updated.count !== 1) throw conflict('ALREADY_RESPONDED', 'This repayment has already been confirmed or rejected');
    await audit(
      {
        action: decision === 'CONFIRMED' ? AuditActions.SETTLEMENT_CONFIRMED : AuditActions.SETTLEMENT_REJECTED,
        actorId: auth.user.id,
        entityType: 'settlement',
        entityId: existing.id,
        metadata: { groupId: membership.groupId },
        req,
      },
      tx,
    );
    return tx.settlement.findUniqueOrThrow({ where: { id: existing.id }, include: settlementInclude });
  });
}

settlementsRouter.post('/:settlementId/confirm', requireWritableGroup, async (req, res) => {
  const settlement = await respond(req, 'CONFIRMED', null);
  res.json({ settlement: present(req, settlement) });
});

settlementsRouter.post('/:settlementId/reject', requireWritableGroup, async (req, res) => {
  const { reason } = parseBody(rejectSchema, req);
  const settlement = await respond(req, 'REJECTED', reason || null);
  const groupId = membershipOf(req).groupId;
  fireAndForget(
    (async () => {
      const [group, payer] = await Promise.all([
        prisma.group.findUniqueOrThrow({ where: { id: groupId }, select: { name: true, currency: true } }),
        prisma.user.findUniqueOrThrow({ where: { id: settlement.fromUserId }, select: { email: true, name: true } }),
      ]);
      await emailService.sendRepaymentRejected(payer.email, {
        payerName: payer.name,
        recipientName: settlement.toUser.name,
        groupName: group.name,
        groupId,
        amountMinor: settlement.amountPaise,
        currency: group.currency,
        reason: settlement.rejectReason,
      });
    })(),
  );
  res.json({ settlement: present(req, settlement) });
});

settlementsRouter.delete('/:settlementId', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const settlementId = param(req, 'settlementId');

  await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, membership.groupId);
    const existing = await tx.settlement.findFirst({ where: { id: settlementId, groupId: membership.groupId } });
    if (!existing) throw notFound('Repayment not found');
    if (!mayDelete(existing, auth.user.id, membership.role)) {
      throw forbidden(
        existing.status === 'CONFIRMED'
          ? 'A confirmed repayment can only be removed by the person who paid it'
          : 'Only the person who recorded this repayment or a group owner can delete it',
        existing.status === 'CONFIRMED' ? 'CONFIRMED_REPAYMENT_LOCKED' : 'FORBIDDEN',
      );
    }
    await tx.settlement.delete({ where: { id: settlementId } });
    await audit(
      { action: AuditActions.SETTLEMENT_DELETED, actorId: auth.user.id, entityType: 'settlement', entityId: settlementId, metadata: { groupId: membership.groupId }, req },
      tx,
    );
  });
  res.status(204).end();
});
