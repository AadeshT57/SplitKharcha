import type { Prisma } from '@prisma/client';
import type { Request } from 'express';
import { Router } from 'express';
import { z } from 'zod';
import { badRequest, forbidden, notFound } from '../../common/errors.js';
import { authOf, membershipOf, requireGroupPermission, requireWritableGroup } from '../../common/middleware/auth.js';
import { groupRoleHasPermission } from '../../common/permissions.js';
import { amountPaiseSchema, idParam, isoDateSchema, param, parseBody } from '../../common/validation.js';
import { dateOf, isoOf, nextOccurrence, todayIso } from '../../lib/dates.js';
import { prisma } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { EXPENSE_CATEGORIES } from '../expenses/expense.service.js';
import { computeSplits } from '../finance/splits.js';
import { assertActiveMembers, lockWritableGroup } from '../groups/groupLock.js';
import { recurringSplitSchema, runRecurringExpenses } from './recurring.service.js';

export const recurringRouter = Router({ mergeParams: true });

const recurringSelect = {
  id: true,
  description: true,
  category: true,
  notes: true,
  amountPaise: true,
  split: true,
  frequency: true,
  startDate: true,
  endDate: true,
  nextRunOn: true,
  pausedAt: true,
  pauseReason: true,
  lastRunAt: true,
  createdAt: true,
  createdById: true,
  paidBy: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  _count: { select: { expenses: true } },
} satisfies Prisma.RecurringExpenseSelect;

type RecurringRow = Prisma.RecurringExpenseGetPayload<{ select: typeof recurringSelect }>;

function canManage(req: Request, rule: { createdById: string }) {
  return rule.createdById === authOf(req).user.id || groupRoleHasPermission(membershipOf(req).role, 'expense.manageAny');
}

function present(req: Request, r: RecurringRow) {
  const { createdById, _count, ...rest } = r;
  return {
    ...rest,
    startDate: isoOf(r.startDate),
    endDate: r.endDate ? isoOf(r.endDate) : null,
    nextRunOn: isoOf(r.nextRunOn),
    active: r.pausedAt === null,
    generatedCount: _count.expenses,
    canManage: !membershipOf(req).archived && canManage(req, { createdById }),
  };
}

recurringRouter.get('/', async (req, res) => {
  const { groupId } = membershipOf(req);
  const rules = await prisma.recurringExpense.findMany({ where: { groupId }, select: recurringSelect, orderBy: { createdAt: 'desc' } });
  res.json({ recurring: rules.map((r) => present(req, r)) });
});

const createSchema = z
  .object({
    description: z.string().trim().min(1, 'Description is required').max(140),
    amountPaise: amountPaiseSchema,
    paidById: idParam,
    category: z.enum(EXPENSE_CATEGORIES).default('OTHER'),
    notes: z.string().trim().max(1000).optional(),
    split: recurringSplitSchema,
    frequency: z.enum(['WEEKLY', 'MONTHLY']),
    startDate: isoDateSchema,
    endDate: isoDateSchema.optional(),
  })
  .refine((v) => !v.endDate || v.endDate >= v.startDate, { message: 'The end date must be on or after the start date', path: ['endDate'] });

recurringRouter.post('/', requireGroupPermission('expense.create'), requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const body = parseBody(createSchema, req);
  const splits = computeSplits(body.amountPaise, body.split);

  const created = await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, groupId);
    await assertActiveMembers(tx, groupId, [body.paidById, ...splits.map((s) => s.userId)]);
    const rule = await tx.recurringExpense.create({
      data: {
        groupId,
        createdById: auth.user.id,
        description: body.description,
        category: body.category,
        notes: body.notes || null,
        amountPaise: body.amountPaise,
        paidById: body.paidById,
        split: body.split,
        frequency: body.frequency,
        anchorDay: dateOf(body.startDate).getUTCDate(),
        startDate: dateOf(body.startDate),
        endDate: body.endDate ? dateOf(body.endDate) : null,
        nextRunOn: dateOf(body.startDate),
      },
      select: { id: true },
    });
    await audit({ action: AuditActions.RECURRING_CREATED, actorId: auth.user.id, entityType: 'recurring', entityId: rule.id, groupId, req }, tx);
    return rule;
  });

  // Occurrences on or before today are created straight away.
  const run = await runRecurringExpenses({ ruleId: created.id });
  const rule = await prisma.recurringExpense.findUniqueOrThrow({ where: { id: created.id }, select: recurringSelect });
  res.status(201).json({ recurring: present(req, rule), generated: run.expensesCreated });
});

const updateSchema = z
  .object({ active: z.boolean().optional(), endDate: isoDateSchema.nullable().optional() })
  .refine((v) => v.active !== undefined || v.endDate !== undefined, 'Nothing to update');

recurringRouter.patch('/:recurringId', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const recurringId = param(req, 'recurringId');
  const body = parseBody(updateSchema, req);

  await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, groupId);
    const rule = await tx.recurringExpense.findFirst({ where: { id: recurringId, groupId } });
    if (!rule) throw notFound('Recurring expense not found');
    if (!canManage(req, rule)) throw forbidden('Only the person who set this up or a group owner can change it');

    const data: Prisma.RecurringExpenseUpdateInput = {};
    if (body.endDate !== undefined) {
      if (body.endDate && body.endDate < isoOf(rule.startDate)) throw badRequest('INVALID_END_DATE', 'The end date must be on or after the start date');
      data.endDate = body.endDate ? dateOf(body.endDate) : null;
    }
    if (body.active === false && !rule.pausedAt) {
      data.pausedAt = new Date();
      data.pauseReason = 'Paused by a member';
    }
    if (body.active === true && rule.pausedAt) {
      const splits = computeSplits(rule.amountPaise, recurringSplitSchema.parse(rule.split));
      await assertActiveMembers(tx, groupId, [rule.paidById, ...splits.map((s) => s.userId)]);
      // Resuming continues from today rather than back-filling the paused period.
      const today = todayIso();
      let next = isoOf(rule.nextRunOn);
      while (next < today) next = nextOccurrence(next, rule.frequency, rule.anchorDay);
      const end = body.endDate !== undefined ? body.endDate : rule.endDate ? isoOf(rule.endDate) : null;
      if (end && next > end) throw badRequest('SERIES_ENDED', 'This series has ended. Set a later end date to resume it.');
      data.pausedAt = null;
      data.pauseReason = null;
      data.nextRunOn = dateOf(next);
    }
    await tx.recurringExpense.update({ where: { id: rule.id }, data });
    await audit(
      {
        action: body.active === false ? AuditActions.RECURRING_PAUSED : AuditActions.RECURRING_UPDATED,
        actorId: auth.user.id,
        entityType: 'recurring',
        entityId: rule.id,
        groupId,
        req,
      },
      tx,
    );
  });

  await runRecurringExpenses({ ruleId: recurringId });
  const rule = await prisma.recurringExpense.findUniqueOrThrow({ where: { id: recurringId }, select: recurringSelect });
  res.json({ recurring: present(req, rule) });
});

recurringRouter.delete('/:recurringId', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const recurringId = param(req, 'recurringId');

  await prisma.$transaction(async (tx) => {
    const rule = await tx.recurringExpense.findFirst({ where: { id: recurringId, groupId }, select: { id: true, createdById: true } });
    if (!rule) throw notFound('Recurring expense not found');
    if (!canManage(req, rule)) throw forbidden('Only the person who set this up or a group owner can delete it');
    // Expenses already created stay; they simply lose the link to the series.
    await tx.recurringExpense.delete({ where: { id: rule.id } });
    await audit({ action: AuditActions.RECURRING_DELETED, actorId: auth.user.id, entityType: 'recurring', entityId: rule.id, groupId, req }, tx);
  });
  res.status(204).end();
});
