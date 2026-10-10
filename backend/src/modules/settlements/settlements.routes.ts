import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { badRequest, forbidden, notFound } from '../../common/errors.js';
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
import { prisma } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { assertActiveMembers, lockWritableGroup } from '../groups/groupLock.js';

export const settlementsRouter = Router({ mergeParams: true });

const settlementInclude = {
  fromUser: { select: { id: true, name: true } },
  toUser: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.SettlementInclude;

type SettlementWithRelations = Prisma.SettlementGetPayload<{ include: typeof settlementInclude }>;

function present(req: Request, s: SettlementWithRelations) {
  const auth = authOf(req);
  const membership = membershipOf(req);
  return {
    id: s.id,
    groupId: s.groupId,
    fromUser: s.fromUser,
    toUser: s.toUser,
    amountPaise: s.amountPaise,
    settledOn: s.settledOn.toISOString().slice(0, 10),
    note: s.note,
    createdBy: s.createdBy,
    createdAt: s.createdAt,
    canDelete:
      !membership.archived &&
      (s.createdById === auth.user.id || groupRoleHasPermission(membership.role, 'settlement.manageAny')),
  };
}

settlementsRouter.get('/', async (req, res) => {
  const { groupId } = membershipOf(req);
  const q = parseQuery(paginationSchema, req);
  const [items, total] = await Promise.all([
    prisma.settlement.findMany({
      where: { groupId },
      include: settlementInclude,
      orderBy: [{ settledOn: 'desc' }, { createdAt: 'desc' }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.settlement.count({ where: { groupId } }),
  ]);
  res.json({
    settlements: items.map((s) => present(req, s)),
    pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) },
  });
});

const settlementBodySchema = z
  .object({
    fromUserId: idParam,
    toUserId: idParam,
    amountPaise: amountPaiseSchema,
    settledOn: isoDateSchema,
    note: z.string().trim().max(280).optional(),
  })
  .refine((v) => v.fromUserId !== v.toUserId, { message: 'Payer and recipient must be different people', path: ['toUserId'] });

settlementsRouter.post('/', requireGroupPermission('settlement.create'), requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const body = parseBody(settlementBodySchema, req);
  const idempotencyKey = readIdempotencyKey(req);

  const involvesCaller = body.fromUserId === auth.user.id || body.toUserId === auth.user.id;
  if (!involvesCaller && !groupRoleHasPermission(membership.role, 'settlement.recordForOthers')) {
    throw forbidden('You can only record repayments you made or received');
  }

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

  try {
    const settlement = await prisma.$transaction(async (tx) => {
      await lockWritableGroup(tx, membership.groupId);
      await assertActiveMembers(tx, membership.groupId, [body.fromUserId, body.toUserId]);
      const created = await tx.settlement.create({
        data: {
          groupId: membership.groupId,
          fromUserId: body.fromUserId,
          toUserId: body.toUserId,
          amountPaise: body.amountPaise,
          settledOn: new Date(body.settledOn),
          note: body.note || null,
          createdById: auth.user.id,
          idempotencyKey,
        },
        include: settlementInclude,
      });
      await audit(
        { action: AuditActions.SETTLEMENT_RECORDED, actorId: auth.user.id, entityType: 'settlement', entityId: created.id, metadata: { groupId: membership.groupId }, req },
        tx,
      );
      return created;
    });
    res.status(201).json({ settlement: present(req, settlement) });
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
});

settlementsRouter.delete('/:settlementId', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const settlementId = param(req, 'settlementId');

  await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, membership.groupId);
    const existing = await tx.settlement.findFirst({ where: { id: settlementId, groupId: membership.groupId } });
    if (!existing) throw notFound('Repayment not found');
    const allowed = existing.createdById === auth.user.id || groupRoleHasPermission(membership.role, 'settlement.manageAny');
    if (!allowed) throw forbidden('Only the person who recorded this repayment or a group owner can delete it');
    await tx.settlement.delete({ where: { id: settlementId } });
    await audit(
      { action: AuditActions.SETTLEMENT_DELETED, actorId: auth.user.id, entityType: 'settlement', entityId: settlementId, metadata: { groupId: membership.groupId }, req },
      tx,
    );
  });
  res.status(204).end();
});
