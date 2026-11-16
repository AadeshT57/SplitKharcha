import { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { badRequest, forbidden, notFound } from '../../common/errors.js';
import { authOf, membershipOf, requireGroupPermission, requireWritableGroup } from '../../common/middleware/auth.js';
import { groupRoleHasPermission } from '../../common/permissions.js';
import { idParam, isoDateSchema, paginationSchema, param, parseBody, parseQuery, readIdempotencyKey } from '../../common/validation.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { assertActiveMembers, lockWritableGroup } from '../groups/groupLock.js';
import { attachmentsRouter } from './attachments.routes.js';
import { commentsRouter } from './comments.routes.js';
import { EXPENSE_CATEGORIES, expenseBodySchema, resolveExpense } from './expense.service.js';

export { EXPENSE_CATEGORIES } from './expense.service.js';

export const expensesRouter = Router({ mergeParams: true });

export const expenseInclude = {
  paidBy: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  splits: { select: { userId: true, sharePaise: true, basisPoints: true, shares: true, user: { select: { name: true } } } },
  _count: { select: { attachments: true, comments: true } },
} satisfies Prisma.ExpenseInclude;

type ExpenseWithRelations = Prisma.ExpenseGetPayload<{ include: typeof expenseInclude }>;

export function canManageExpense(req: Request, expense: { createdById: string }): boolean {
  const auth = authOf(req);
  const membership = membershipOf(req);
  return expense.createdById === auth.user.id || groupRoleHasPermission(membership.role, 'expense.manageAny');
}

function present(req: Request, e: ExpenseWithRelations) {
  return {
    id: e.id,
    groupId: e.groupId,
    description: e.description,
    category: e.category,
    notes: e.notes,
    amountPaise: e.amountPaise,
    currency: membershipOf(req).currency,
    foreign:
      e.originalCurrency && e.originalAmountMinor !== null && e.exchangeRate
        ? { currency: e.originalCurrency, amountMinor: e.originalAmountMinor, rate: e.exchangeRate.toString() }
        : null,
    items: e.items,
    taxTipPaise: e.taxTipPaise,
    recurringExpenseId: e.recurringExpenseId,
    expenseDate: e.expenseDate.toISOString().slice(0, 10),
    splitType: e.splitType,
    state: e.state,
    draftParticipantIds: e.draftParticipantIds,
    paidBy: e.paidBy,
    createdBy: e.createdBy,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
    attachmentCount: e._count.attachments,
    commentCount: e._count.comments,
    splits: e.splits
      .map((s) => ({ userId: s.userId, name: s.user.name, sharePaise: s.sharePaise, basisPoints: s.basisPoints, shares: s.shares }))
      .sort((a, b) => b.sharePaise - a.sharePaise || a.name.localeCompare(b.name)),
    canEdit: canManageExpense(req, e) && !membershipOf(req).archived,
  };
}

export async function findGroupExpense(db: Tx | typeof prisma, groupId: string, expenseId: string) {
  // Scoped by groupId: an expense ID from another group is indistinguishable from a missing one.
  const expense = await db.expense.findFirst({ where: { id: expenseId, groupId }, include: expenseInclude });
  if (!expense) throw notFound('Expense not found');
  return expense;
}

// ── List with search and filters ──────────────────────────────────────────────

const listQuerySchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  category: z.enum(EXPENSE_CATEGORIES).optional(),
  paidById: idParam.optional(),
  participantId: idParam.optional(),
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
  minAmountPaise: z.coerce.number().int().min(0).optional(),
  maxAmountPaise: z.coerce.number().int().min(0).optional(),
  sort: z.enum(['date_desc', 'date_asc', 'amount_desc', 'amount_asc']).default('date_desc'),
});

expensesRouter.get('/', async (req, res) => {
  const { groupId } = membershipOf(req);
  const q = parseQuery(listQuerySchema, req);

  const where: Prisma.ExpenseWhereInput = {
    groupId,
    ...(q.q ? { description: { contains: q.q, mode: 'insensitive' } } : {}),
    ...(q.category ? { category: q.category } : {}),
    ...(q.paidById ? { paidById: q.paidById } : {}),
    ...(q.participantId ? { splits: { some: { userId: q.participantId } } } : {}),
    ...(q.from || q.to
      ? { expenseDate: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } }
      : {}),
    ...(q.minAmountPaise !== undefined || q.maxAmountPaise !== undefined
      ? {
          amountPaise: {
            ...(q.minAmountPaise !== undefined ? { gte: q.minAmountPaise } : {}),
            ...(q.maxAmountPaise !== undefined ? { lte: q.maxAmountPaise } : {}),
          },
        }
      : {}),
  };

  const orderBy: Prisma.ExpenseOrderByWithRelationInput[] = {
    date_desc: [{ expenseDate: 'desc' as const }, { createdAt: 'desc' as const }],
    date_asc: [{ expenseDate: 'asc' as const }, { createdAt: 'asc' as const }],
    amount_desc: [{ amountPaise: 'desc' as const }, { createdAt: 'desc' as const }],
    amount_asc: [{ amountPaise: 'asc' as const }, { createdAt: 'desc' as const }],
  }[q.sort];

  const [items, total, sum] = await Promise.all([
    prisma.expense.findMany({ where, include: expenseInclude, orderBy, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    prisma.expense.count({ where }),
    prisma.expense.aggregate({ where, _sum: { amountPaise: true } }),
  ]);

  res.json({
    expenses: items.map((e) => present(req, e)),
    pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) },
    filteredTotalPaise: sum._sum.amountPaise ?? 0,
  });
});

// ── Create ────────────────────────────────────────────────────────────────────

expensesRouter.post('/', requireGroupPermission('expense.create'), requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId, currency } = membershipOf(req);
  const body = parseBody(expenseBodySchema, req);
  const idempotencyKey = readIdempotencyKey(req);
  const resolved = resolveExpense(body, currency);

  if (idempotencyKey) {
    const existing = await prisma.expense.findUnique({
      where: { groupId_createdById_idempotencyKey: { groupId, createdById: auth.user.id, idempotencyKey } },
      include: expenseInclude,
    });
    if (existing) {
      res.setHeader('Idempotent-Replayed', 'true');
      res.status(200).json({ expense: present(req, existing) });
      return;
    }
  }

  try {
    const expense = await prisma.$transaction(async (tx) => {
      await lockWritableGroup(tx, groupId, currency);
      await assertActiveMembers(tx, groupId, [body.paidById, ...resolved.splits.map((s) => s.userId)]);
      const created = await tx.expense.create({
        data: {
          groupId,
          description: body.description,
          category: body.category,
          notes: body.notes || null,
          amountPaise: resolved.amountPaise,
          originalCurrency: resolved.originalCurrency,
          originalAmountMinor: resolved.originalAmountMinor,
          exchangeRate: resolved.exchangeRate,
          items: resolved.items,
          taxTipPaise: resolved.taxTipPaise,
          paidById: body.paidById,
          createdById: auth.user.id,
          expenseDate: new Date(body.expenseDate),
          splitType: body.split.type,
          idempotencyKey,
          splits: { create: resolved.splits },
        },
        include: expenseInclude,
      });
      await audit({ action: AuditActions.EXPENSE_CREATED, actorId: auth.user.id, entityType: 'expense', entityId: created.id, groupId, req }, tx);
      return created;
    });
    res.status(201).json({ expense: present(req, expense) });
  } catch (err) {
    // A concurrent retry with the same key won the race: return the stored result.
    if (idempotencyKey && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const existing = await prisma.expense.findUniqueOrThrow({
        where: { groupId_createdById_idempotencyKey: { groupId, createdById: auth.user.id, idempotencyKey } },
        include: expenseInclude,
      });
      res.setHeader('Idempotent-Replayed', 'true');
      res.status(200).json({ expense: present(req, existing) });
      return;
    }
    throw err;
  }
});

// ── Read / update / delete ────────────────────────────────────────────────────

expensesRouter.get('/:expenseId', async (req, res) => {
  const { groupId } = membershipOf(req);
  const expense = await findGroupExpense(prisma, groupId, param(req, 'expenseId'));
  const [settlements, adjustments] = await Promise.all([
    prisma.settlement.findMany({
      where: { expenseId: expense.id, status: { in: ['CONFIRMED', 'PENDING'] } },
      select: { fromUserId: true, amountPaise: true, status: true },
    }),
    prisma.splitAdjustment.findMany({
      where: { expenseId: expense.id },
      orderBy: { createdAt: 'desc' },
      select: { id: true, status: true, createdAt: true, requestedBy: { select: { id: true, name: true } } },
    }),
  ]);
  const coverage = expense.splits.map((split) => {
    const rows = settlements.filter((row) => row.fromUserId === split.userId);
    return {
      userId: split.userId,
      sharePaise: split.sharePaise,
      paidPaise: rows.filter((row) => row.status === 'CONFIRMED').reduce((sum, row) => sum + row.amountPaise, 0),
      pendingPaise: rows.filter((row) => row.status === 'PENDING').reduce((sum, row) => sum + row.amountPaise, 0),
    };
  });
  res.json({ expense: { ...present(req, expense), coverage, adjustments } });
});

expensesRouter.put('/:expenseId', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId, currency } = membershipOf(req);
  const expenseId = param(req, 'expenseId');
  const body = parseBody(expenseBodySchema, req);
  const resolved = resolveExpense(body, currency);

  const expense = await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, groupId, currency);
    const existing = await findGroupExpense(tx, groupId, expenseId);
    if (!canManageExpense(req, existing)) throw forbidden('Only the person who added this expense or a group owner can edit it');

    // People already on this expense may stay on it even if they have since left the group.
    const previouslyInvolved = new Set([existing.paidById, ...existing.splits.map((s) => s.userId)]);
    const newlyInvolved = [body.paidById, ...resolved.splits.map((s) => s.userId)].filter((id) => !previouslyInvolved.has(id));
    if (newlyInvolved.length > 0) await assertActiveMembers(tx, groupId, newlyInvolved);

    await tx.expenseSplit.deleteMany({ where: { expenseId } });
    const updated = await tx.expense.update({
      where: { id: expenseId },
      data: {
        description: body.description,
        category: body.category,
        notes: body.notes || null,
        amountPaise: resolved.amountPaise,
        originalCurrency: resolved.originalCurrency,
        originalAmountMinor: resolved.originalAmountMinor,
        exchangeRate: resolved.exchangeRate,
        items: resolved.items,
        taxTipPaise: resolved.taxTipPaise,
        paidById: body.paidById,
        expenseDate: new Date(body.expenseDate),
        splitType: body.split.type,
        splits: { create: resolved.splits },
      },
      include: expenseInclude,
    });
    await audit({ action: AuditActions.EXPENSE_UPDATED, actorId: auth.user.id, entityType: 'expense', entityId: expenseId, groupId, req }, tx);
    return updated;
  });

  res.json({ expense: present(req, expense) });
});

expensesRouter.delete('/:expenseId', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const expenseId = param(req, 'expenseId');

  await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, groupId);
    const existing = await findGroupExpense(tx, groupId, expenseId);
    if (!canManageExpense(req, existing)) throw forbidden('Only the person who added this expense or a group owner can delete it');
    await tx.expense.delete({ where: { id: expenseId } });
    await audit({ action: AuditActions.EXPENSE_DELETED, actorId: auth.user.id, entityType: 'expense', entityId: expenseId, groupId, req }, tx);
  });
  res.status(204).end();
});

async function replaceSplit(tx: Tx, expenseId: string, resolved: ReturnType<typeof resolveExpense>, extra: { state?: 'POSTED' | 'DRAFT'; splitType: ExpenseWithRelations['splitType']; items: Prisma.InputJsonValue | typeof Prisma.DbNull }) {
  await tx.expenseSplit.deleteMany({ where: { expenseId } });
  return tx.expense.update({
    where: { id: expenseId },
    data: {
      amountPaise: resolved.amountPaise,
      items: extra.items,
      taxTipPaise: resolved.taxTipPaise,
      splitType: extra.splitType,
      ...(extra.state ? { state: extra.state } : {}),
      splits: { create: resolved.splits },
    },
    include: expenseInclude,
  });
}

expensesRouter.post('/:expenseId/only-for', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId, currency } = membershipOf(req);
  const expenseId = param(req, 'expenseId');
  const { userId } = parseBody(z.object({ userId: idParam }), req);
  const expense = await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, groupId, currency);
    const existing = await findGroupExpense(tx, groupId, expenseId);
    if (existing.state !== 'POSTED') throw badRequest('BILL_OPEN', 'Lock the open bill before changing who it is for');
    if (!canManageExpense(req, existing)) throw forbidden('Only the person who added this expense or a group owner can change the split');
    await assertActiveMembers(tx, groupId, [userId]);
    const resolved = resolveExpense(
      { amountPaise: existing.amountPaise, split: { type: 'EXACT', shares: [{ userId, amountPaise: existing.amountPaise }] } },
      currency,
    );
    const updated = await replaceSplit(tx, expenseId, resolved, { splitType: 'EXACT', items: Prisma.DbNull });
    await audit({ action: AuditActions.EXPENSE_UPDATED, actorId: auth.user.id, entityType: 'expense', entityId: expenseId, groupId, metadata: { onlyFor: userId }, req }, tx);
    return updated;
  });
  res.json({ expense: present(req, expense) });
});

expensesRouter.post('/:expenseId/leave-out', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const expenseId = param(req, 'expenseId');
  const existing = await findGroupExpense(prisma, groupId, expenseId);
  const mine = existing.splits.find((split) => split.userId === auth.user.id && split.sharePaise > 0);
  if (!mine) throw badRequest('NOT_ON_BILL', 'You are not sharing this expense');
  if (existing.splits.filter((split) => split.sharePaise > 0).length < 2) throw badRequest('LAST_PERSON', 'Someone has to remain on the expense');
  const pending = await prisma.splitAdjustment.findFirst({ where: { expenseId, requestedById: auth.user.id, status: 'PENDING' } });
  if (pending) {
    res.status(200).json({ adjustment: pending });
    return;
  }
  const adjustment = await prisma.splitAdjustment.create({
    data: { expenseId, requestedById: auth.user.id },
    select: { id: true, status: true, createdAt: true, requestedBy: { select: { id: true, name: true } } },
  });
  res.status(201).json({ adjustment });
});

expensesRouter.post('/:expenseId/adjustments/:adjustmentId/accept', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId, currency } = membershipOf(req);
  const expenseId = param(req, 'expenseId');
  const adjustmentId = param(req, 'adjustmentId');
  const expense = await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, groupId, currency);
    const existing = await findGroupExpense(tx, groupId, expenseId);
    if (!canManageExpense(req, existing)) throw forbidden('Only the person who added this expense or a group owner can accept this');
    const adjustment = await tx.splitAdjustment.findFirst({ where: { id: adjustmentId, expenseId, status: 'PENDING' } });
    if (!adjustment) throw notFound('Request not found');
    const remaining = existing.splits.filter((split) => split.userId !== adjustment.requestedById && split.sharePaise > 0).map((split) => split.userId);
    if (remaining.length === 0) throw badRequest('LAST_PERSON', 'Someone has to remain on the expense');
    let resolved;
    let splitType: ExpenseWithRelations['splitType'] = 'EQUAL';
    let items: Prisma.InputJsonValue | typeof Prisma.DbNull = Prisma.DbNull;
    if (existing.splitType === 'ITEMIZED' && Array.isArray(existing.items)) {
      const nextItems = existing.items.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const row = item as { name?: string; amountPaise?: number; participantIds?: string[] };
        return { ...row, participantIds: (row.participantIds ?? []).filter((id) => id !== adjustment.requestedById) };
      });
      if (nextItems.some((item) => item && typeof item === 'object' && 'participantIds' in item && (item as { participantIds: string[] }).participantIds.length === 0)) {
        throw badRequest('ITEM_EMPTY', 'An item would have nobody left on it. Edit the bill instead.');
      }
      resolved = resolveExpense({ split: { type: 'ITEMIZED', items: nextItems as never, taxTipPaise: existing.taxTipPaise ?? 0 } }, currency);
      splitType = 'ITEMIZED';
      items = nextItems as Prisma.InputJsonValue;
    } else {
      resolved = resolveExpense({ amountPaise: existing.amountPaise, split: { type: 'EQUAL', participantIds: remaining } }, currency);
    }
    const updated = await replaceSplit(tx, expenseId, resolved, { splitType, items });
    await tx.splitAdjustment.update({ where: { id: adjustmentId }, data: { status: 'ACCEPTED' } });
    await audit({ action: AuditActions.EXPENSE_UPDATED, actorId: auth.user.id, entityType: 'expense', entityId: expenseId, groupId, req }, tx);
    return updated;
  });
  res.json({ expense: present(req, expense) });
});

expensesRouter.post('/:expenseId/adjustments/:adjustmentId/decline', requireWritableGroup, async (req, res) => {
  const { groupId } = membershipOf(req);
  const expenseId = param(req, 'expenseId');
  const adjustmentId = param(req, 'adjustmentId');
  const existing = await findGroupExpense(prisma, groupId, expenseId);
  if (!canManageExpense(req, existing)) throw forbidden('Only the person who added this expense or a group owner can decline this');
  const result = await prisma.splitAdjustment.updateMany({ where: { id: adjustmentId, expenseId, status: 'PENDING' }, data: { status: 'DECLINED' } });
  if (result.count === 0) throw notFound('Request not found');
  res.status(204).end();
});

const billItemsSchema = z.object({
  items: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        amountPaise: z.number().int().positive(),
        participantIds: z.array(idParam).min(1),
      }),
    )
    .max(100),
});

expensesRouter.patch('/:expenseId/bill', requireWritableGroup, async (req, res) => {
  const { groupId } = membershipOf(req);
  const expenseId = param(req, 'expenseId');
  const body = parseBody(billItemsSchema, req);
  const existing = await findGroupExpense(prisma, groupId, expenseId);
  if (existing.state !== 'DRAFT') throw badRequest('BILL_LOCKED', 'This bill is already locked');
  const members = new Set((await prisma.groupMember.findMany({ where: { groupId }, select: { userId: true } })).map((m) => m.userId));
  if (body.items.some((item) => item.participantIds.some((id) => !members.has(id)))) throw badRequest('NOT_A_MEMBER', 'Every person on an item has to be in the group');
  const expense = await prisma.expense.update({ where: { id: expenseId }, data: { items: body.items }, include: expenseInclude });
  res.json({ expense: present(req, expense) });
});

expensesRouter.post('/:expenseId/lock', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId, currency } = membershipOf(req);
  const expenseId = param(req, 'expenseId');
  const expense = await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, groupId, currency);
    const existing = await findGroupExpense(tx, groupId, expenseId);
    if (existing.state !== 'DRAFT') throw badRequest('BILL_LOCKED', 'This bill is already locked');
    if (!canManageExpense(req, existing)) throw forbidden('Only the person who opened this bill or a group owner can lock it');
    if (!Array.isArray(existing.items) || existing.items.length === 0) throw badRequest('BILL_EMPTY', 'Add at least one item before locking the bill');
    const resolved = resolveExpense({ split: { type: 'ITEMIZED', items: existing.items as never, taxTipPaise: existing.taxTipPaise ?? 0 } }, currency);
    const updated = await replaceSplit(tx, expenseId, resolved, { state: 'POSTED', splitType: 'ITEMIZED', items: existing.items as Prisma.InputJsonValue });
    await audit({ action: AuditActions.EXPENSE_UPDATED, actorId: auth.user.id, entityType: 'expense', entityId: expenseId, groupId, metadata: { locked: true }, req }, tx);
    return updated;
  });
  res.json({ expense: present(req, expense) });
});

expensesRouter.use('/:expenseId/attachments', attachmentsRouter);
expensesRouter.use('/:expenseId/comments', commentsRouter);
