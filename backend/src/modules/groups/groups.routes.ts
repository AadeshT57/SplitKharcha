import { Router } from 'express';
import { z } from 'zod';
import { badRequest, conflict, forbidden, notFound } from '../../common/errors.js';
import {
  authOf,
  membershipOf,
  requireGroupMember,
  requireGroupPermission,
  requireWritableGroup,
} from '../../common/middleware/auth.js';
import { limiters } from '../../common/middleware/rateLimit.js';
import { emailSchema, param, parseBody, parseQuery } from '../../common/validation.js';
import { prisma } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { simplifyDebts } from '../finance/balances.js';
import { netBalancesForGroup, netBalancesForGroups } from '../finance/balances.repository.js';
import { expensesRouter } from '../expenses/expenses.routes.js';
import { groupInvitationsRouter } from '../invitations/invitations.routes.js';
import { settlementsRouter } from '../settlements/settlements.routes.js';
import { currencySchema } from '../../lib/currency.js';
import { recurringRouter } from '../recurring/recurring.routes.js';
import { livingRouter } from './living.routes.js';
import { activityQuerySchema, groupActivity } from './activity.service.js';
import { buildGroupCsv, buildGroupReport, exportQuerySchema } from './export.service.js';
import { lockWritableGroup } from './groupLock.js';
import { reminderSchema, sendPaymentReminder } from './reminders.service.js';

export const groupsRouter = Router();

const groupNameSchema = z.string().trim().min(1, 'Group name is required').max(80);
const descriptionSchema = z.string().trim().max(500);

const memberSelect = {
  role: true,
  joinedAt: true,
  user: { select: { id: true, name: true, email: true, isPlaceholder: true } },
} as const;

// ── Group list / create ───────────────────────────────────────────────────────

const listQuerySchema = z.object({ status: z.enum(['active', 'archived', 'all']).default('active') });

groupsRouter.get('/', async (req, res) => {
  const auth = authOf(req);
  const { status } = parseQuery(listQuerySchema, req);

  const memberships = await prisma.groupMember.findMany({
    where: {
      userId: auth.user.id,
      ...(status === 'active' ? { group: { archivedAt: null } } : {}),
      ...(status === 'archived' ? { group: { archivedAt: { not: null } } } : {}),
    },
    select: {
      role: true,
      group: {
        select: {
          id: true,
          name: true,
          description: true,
          currency: true,
          kind: true,
          archivedAt: true,
          createdAt: true,
          _count: { select: { members: true, expenses: true } },
        },
      },
    },
    orderBy: { group: { updatedAt: 'desc' } },
  });

  const groupIds = memberships.map((m) => m.group.id);
  const [balances, totals, waiting] = await Promise.all([
    netBalancesForGroups(groupIds),
    prisma.expense.groupBy({ by: ['groupId'], where: { groupId: { in: groupIds }, state: 'POSTED' }, _sum: { amountPaise: true } }),
    groupIds.length === 0
      ? Promise.resolve([])
      : prisma.settlement.groupBy({
          by: ['groupId'],
          where: { toUserId: auth.user.id, status: 'PENDING', groupId: { in: groupIds } },
          _count: { _all: true },
        }),
  ]);
  const totalByGroup = new Map(totals.map((t) => [t.groupId, t._sum.amountPaise ?? 0]));
  const waitingByGroup = new Map(waiting.map((w) => [w.groupId, w._count._all]));

  res.json({
    groups: memberships.map(({ role, group }) => ({
      id: group.id,
      name: group.name,
      description: group.description,
      currency: group.currency,
      kind: group.kind,
      archivedAt: group.archivedAt,
      createdAt: group.createdAt,
      myRole: role,
      memberCount: group._count.members,
      expenseCount: group._count.expenses,
      totalSpentPaise: totalByGroup.get(group.id) ?? 0,
      myBalancePaise: balances.get(group.id)?.get(auth.user.id) ?? 0,
      paymentsWaiting: waitingByGroup.get(group.id) ?? 0,
    })),
  });
});

const groupKindSchema = z.enum(['GENERAL', 'TRIP', 'HOME']);

const createGroupSchema = z.object({
  name: groupNameSchema,
  description: descriptionSchema.optional(),
  currency: currencySchema.default('INR'),
  kind: groupKindSchema.default('GENERAL'),
});

groupsRouter.post('/', async (req, res) => {
  const auth = authOf(req);
  const body = parseBody(createGroupSchema, req);

  const group = await prisma.$transaction(async (tx) => {
    const created = await tx.group.create({
      data: {
        name: body.name,
        description: body.description || null,
        currency: body.currency,
        kind: body.kind,
        createdById: auth.user.id,
        members: { create: { userId: auth.user.id, role: 'OWNER' } },
      },
      select: { id: true, name: true, description: true, currency: true, kind: true, archivedAt: true, createdAt: true },
    });
    await audit({ action: AuditActions.GROUP_CREATED, actorId: auth.user.id, entityType: 'group', entityId: created.id, req }, tx);
    return created;
  });

  res.status(201).json({ group: { ...group, myRole: 'OWNER' } });
});

// ── Single group (membership required from here on) ───────────────────────────

groupsRouter.use('/:groupId', requireGroupMember);
groupsRouter.use('/:groupId', livingRouter);
groupsRouter.use('/:groupId/expenses', expensesRouter);
groupsRouter.use('/:groupId/settlements', settlementsRouter);
groupsRouter.use('/:groupId/invitations', groupInvitationsRouter);
groupsRouter.use('/:groupId/recurring', recurringRouter);

groupsRouter.get('/:groupId', async (req, res) => {
  const membership = membershipOf(req);
  const group = await prisma.group.findUniqueOrThrow({
    where: { id: membership.groupId },
    select: {
      id: true,
      name: true,
      description: true,
      currency: true,
      kind: true,
      archivedAt: true,
      createdAt: true,
      createdBy: { select: { id: true, name: true } },
      members: { select: memberSelect, orderBy: { joinedAt: 'asc' } },
    },
  });
  const [totals, repaymentsAwaitingMe] = await Promise.all([
    prisma.expense.aggregate({ where: { groupId: group.id, state: 'POSTED' }, _sum: { amountPaise: true }, _count: true }),
    prisma.settlement.count({ where: { groupId: group.id, toUserId: authOf(req).user.id, status: 'PENDING' } }),
  ]);

  res.json({
    group: {
      ...group,
      members: group.members.map((m) => ({
        id: m.user.id,
        name: m.user.name,
        email: m.user.isPlaceholder ? null : m.user.email,
        isGuest: m.user.isPlaceholder,
        role: m.role,
        joinedAt: m.joinedAt,
      })),
      myRole: membership.role,
      totalSpentPaise: totals._sum.amountPaise ?? 0,
      expenseCount: totals._count,
      repaymentsAwaitingMe,
    },
  });
});

const updateGroupSchema = z
  .object({
    name: groupNameSchema.optional(),
    description: descriptionSchema.nullable().optional(),
    currency: currencySchema.optional(),
    kind: groupKindSchema.optional(),
  })
  .refine((v) => v.name !== undefined || v.description !== undefined || v.currency !== undefined || v.kind !== undefined, 'Nothing to update');

groupsRouter.patch('/:groupId', requireGroupPermission('group.update'), requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const body = parseBody(updateGroupSchema, req);

  const group = await prisma.$transaction(async (tx) => {
    const { currency } = await lockWritableGroup(tx, groupId);
    if (body.currency !== undefined && body.currency !== currency) {
      // Stored amounts are in the group currency, so it can only change before any money is recorded.
      const [expenses, settlements, recurring] = await Promise.all([
        tx.expense.count({ where: { groupId } }),
        tx.settlement.count({ where: { groupId } }),
        tx.recurringExpense.count({ where: { groupId } }),
      ]);
      if (expenses + settlements + recurring > 0) {
        throw badRequest('CURRENCY_LOCKED', 'The currency can only be changed before any expenses or repayments are added');
      }
    }
    const updated = await tx.group.update({
      where: { id: groupId },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description || null } : {}),
        ...(body.currency !== undefined ? { currency: body.currency } : {}),
        ...(body.kind !== undefined ? { kind: body.kind } : {}),
      },
      select: { id: true, name: true, description: true, currency: true, kind: true, archivedAt: true },
    });
    await audit({ action: AuditActions.GROUP_UPDATED, actorId: auth.user.id, entityType: 'group', entityId: groupId, req }, tx);
    return updated;
  });
  res.json({ group });
});

groupsRouter.post('/:groupId/archive', requireGroupPermission('group.archive'), async (req, res) => {
  const auth = authOf(req);
  const { groupId, archived } = membershipOf(req);
  if (archived) {
    res.status(204).end();
    return;
  }
  await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, groupId);
    // Archiving freezes the group, so nobody could confirm or reject these afterwards.
    const pending = await tx.settlement.count({ where: { groupId, status: 'PENDING' } });
    if (pending > 0) {
      throw badRequest(
        'PENDING_REPAYMENT',
        pending === 1
          ? 'One repayment is still awaiting confirmation. It must be confirmed, rejected or deleted before the group can be archived.'
          : `${pending} repayments are still awaiting confirmation. They must be confirmed, rejected or deleted before the group can be archived.`,
      );
    }
    await tx.group.update({ where: { id: groupId }, data: { archivedAt: new Date() } });
    await audit({ action: AuditActions.GROUP_ARCHIVED, actorId: auth.user.id, entityType: 'group', entityId: groupId, req }, tx);
  });
  res.status(204).end();
});

groupsRouter.post('/:groupId/restore', requireGroupPermission('group.archive'), async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  await prisma.group.updateMany({ where: { id: groupId, archivedAt: { not: null } }, data: { archivedAt: null } });
  await audit({ action: AuditActions.GROUP_RESTORED, actorId: auth.user.id, entityType: 'group', entityId: groupId, req });
  res.status(204).end();
});

// ── Balances ──────────────────────────────────────────────────────────────────

groupsRouter.get('/:groupId/balances', async (req, res) => {
  const auth = authOf(req);
  const { groupId, currency } = membershipOf(req);
  const [balances, members, pendingPairs] = await Promise.all([
    netBalancesForGroup(groupId),
    prisma.groupMember.findMany({ where: { groupId }, select: { userId: true } }),
    prisma.settlement.groupBy({
      by: ['fromUserId', 'toUserId'],
      where: { groupId, status: 'PENDING' },
      _sum: { amountPaise: true },
      _count: { _all: true },
    }),
  ]);
  for (const m of members) if (!balances.has(m.userId)) balances.set(m.userId, 0);

  // Awaiting the recipient's confirmation: not in balances yet, but shown so nobody pays twice.
  const pending = pendingPairs.map((p) => ({
    fromUserId: p.fromUserId,
    toUserId: p.toUserId,
    amountPaise: p._sum.amountPaise ?? 0,
    count: p._count._all,
  }));
  const pendingBetween = (from: string, to: string) =>
    pending.find((p) => p.fromUserId === from && p.toUserId === to)?.amountPaise ?? 0;
  const pendingTotal = (key: 'fromUserId' | 'toUserId', userId: string) =>
    pending.filter((p) => p[key] === userId).reduce((sum, p) => sum + p.amountPaise, 0);

  const users = await prisma.user.findMany({
    where: { id: { in: [...balances.keys()] } },
    select: { id: true, name: true, upiId: true, emailReminders: true },
  });
  const userById = new Map(users.map((u) => [u.id, u]));
  const nameOf = (id: string) => userById.get(id)?.name ?? 'Former member';
  const memberIds = new Set(members.map((m) => m.userId));

  res.json({
    currency,
    balances: [...balances]
      .map(([userId, netPaise]) => ({
        userId,
        name: nameOf(userId),
        netPaise,
        pendingOutPaise: pendingTotal('fromUserId', userId),
        pendingInPaise: pendingTotal('toUserId', userId),
        isMember: memberIds.has(userId),
      }))
      .sort((a, b) => b.netPaise - a.netPaise || a.name.localeCompare(b.name)),
    suggestedTransfers: simplifyDebts(balances).map((t) => {
      const recipient = userById.get(t.toUserId);
      const debtor = userById.get(t.fromUserId);
      const pendingPaise = pendingBetween(t.fromUserId, t.toUserId);
      return {
        ...t,
        fromName: nameOf(t.fromUserId),
        toName: nameOf(t.toUserId),
        pendingPaise,
        // UPI only settles rupees; shown to the person who has to pay.
        toUpiId: currency === 'INR' && t.fromUserId === auth.user.id && memberIds.has(t.toUserId) ? (recipient?.upiId ?? null) : null,
        canRemind:
          t.toUserId === auth.user.id && pendingPaise === 0 && memberIds.has(t.fromUserId) && (debtor?.emailReminders ?? false),
      };
    }),
    pendingRepayments: pending.map((p) => ({ ...p, fromName: nameOf(p.fromUserId), toName: nameOf(p.toUserId) })),
  });
});

groupsRouter.post('/:groupId/reminders', limiters.reminders, requireWritableGroup, async (req, res) => {
  const result = await sendPaymentReminder(req, parseBody(reminderSchema, req).userId);
  res.status(result.sent ? 201 : 200).json(result);
});

groupsRouter.get('/:groupId/activity', async (req, res) => {
  const { groupId } = membershipOf(req);
  res.json(await groupActivity(groupId, parseQuery(activityQuerySchema, req)));
});

groupsRouter.get('/:groupId/export', limiters.exports, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const { kind } = parseQuery(exportQuerySchema, req);
  const { fileName, csv } = await buildGroupCsv(groupId, kind);
  await audit({ action: AuditActions.GROUP_EXPORTED, actorId: auth.user.id, entityType: 'group', entityId: groupId, metadata: { kind }, req });
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
  // BOM so spreadsheet apps detect UTF-8 (₹ and non-Latin names).
  res.send(`\uFEFF${csv}`);
});

groupsRouter.get('/:groupId/report', async (req, res) => {
  const { groupId } = membershipOf(req);
  res.json(await buildGroupReport(groupId));
});

// ── Members ───────────────────────────────────────────────────────────────────

groupsRouter.get('/:groupId/members', async (req, res) => {
  const { groupId } = membershipOf(req);
  const members = await prisma.groupMember.findMany({ where: { groupId }, select: memberSelect, orderBy: { joinedAt: 'asc' } });
  res.json({
    members: members.map((m) => ({
      id: m.user.id,
      name: m.user.name,
      email: m.user.isPlaceholder ? null : m.user.email,
      isGuest: m.user.isPlaceholder,
      role: m.role,
      joinedAt: m.joinedAt,
    })),
  });
});

const addMemberSchema = z.object({ email: emailSchema });

groupsRouter.post(
  '/:groupId/members',
  limiters.invitations,
  requireGroupPermission('members.manage'),
  requireWritableGroup,
  async (req, res) => {
    const auth = authOf(req);
    const { groupId } = membershipOf(req);
    const { email } = parseBody(addMemberSchema, req);

    const user = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true, email: true, role: true, status: true, isPlaceholder: true } });
    if (!user || user.role !== 'CUSTOMER' || user.status !== 'ACTIVE' || user.isPlaceholder) {
      throw badRequest('USER_NOT_AVAILABLE', 'No active SplitKharcha account matches that email. Share an invite link instead.');
    }

    const existing = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId: user.id } } });
    if (existing) throw conflict('ALREADY_MEMBER', 'This person is already a member of the group');

    const member = await prisma.$transaction(async (tx) => {
      const created = await tx.groupMember.create({ data: { groupId, userId: user.id, role: 'MEMBER' }, select: memberSelect });
      await audit({ action: AuditActions.MEMBER_ADDED, actorId: auth.user.id, targetId: user.id, entityType: 'group', entityId: groupId, req }, tx);
      return created;
    });
    res.status(201).json({ member: { ...member.user, role: member.role, joinedAt: member.joinedAt } });
  },
);

const memberRoleSchema = z.object({ role: z.enum(['OWNER', 'MEMBER']) });

groupsRouter.patch(
  '/:groupId/members/:userId',
  requireGroupPermission('members.manage'),
  requireWritableGroup,
  async (req, res) => {
    const auth = authOf(req);
    const { groupId } = membershipOf(req);
    const userId = param(req, 'userId');
    const { role } = parseBody(memberRoleSchema, req);

    await prisma.$transaction(async (tx) => {
      const target = await tx.groupMember.findUnique({ where: { groupId_userId: { groupId, userId } } });
      if (!target) throw notFound('Member not found');
      if (target.role === 'OWNER' && role === 'MEMBER') {
        const owners = await tx.groupMember.count({ where: { groupId, role: 'OWNER' } });
        if (owners <= 1) throw badRequest('LAST_OWNER', 'A group must keep at least one owner');
      }
      await tx.groupMember.update({ where: { groupId_userId: { groupId, userId } }, data: { role } });
      await audit(
        { action: AuditActions.MEMBER_ROLE_CHANGED, actorId: auth.user.id, targetId: userId, entityType: 'group', entityId: groupId, metadata: { role }, req },
        tx,
      );
    });
    res.status(204).end();
  },
);

groupsRouter.delete('/:groupId/members/:userId', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const userId = param(req, 'userId');
  const isSelf = userId === auth.user.id;
  if (!isSelf && membership.role !== 'OWNER') throw forbidden('Only owners can remove other members');

  await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, membership.groupId);
    const target = await tx.groupMember.findUnique({ where: { groupId_userId: { groupId: membership.groupId, userId } } });
    if (!target) throw notFound('Member not found');
    if (target.role === 'OWNER') {
      const owners = await tx.groupMember.count({ where: { groupId: membership.groupId, role: 'OWNER' } });
      if (owners <= 1) throw badRequest('LAST_OWNER', 'Transfer ownership before the last owner leaves');
    }
    const balance = (await netBalancesForGroup(membership.groupId, tx)).get(userId) ?? 0;
    if (balance !== 0) {
      throw badRequest('OUTSTANDING_BALANCE', 'This member has an outstanding balance. Settle up before removing them.', {
        balancePaise: balance,
      });
    }
    const pending = await tx.settlement.count({
      where: { groupId: membership.groupId, status: 'PENDING', OR: [{ fromUserId: userId }, { toUserId: userId }] },
    });
    if (pending > 0) {
      throw badRequest('PENDING_REPAYMENT', 'A repayment involving this member is awaiting confirmation. Confirm, reject or delete it first.');
    }
    await tx.groupMember.delete({ where: { groupId_userId: { groupId: membership.groupId, userId } } });
    await audit(
      { action: AuditActions.MEMBER_REMOVED, actorId: auth.user.id, targetId: userId, entityType: 'group', entityId: membership.groupId, metadata: { self: isSelf }, req },
      tx,
    );
  });
  res.status(204).end();
});
