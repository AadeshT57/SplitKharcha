import { Prisma } from '@prisma/client';
import { Router } from 'express';
import { authOf } from '../../common/middleware/auth.js';
import { prisma } from '../../lib/prisma.js';
import { GROUP_ACTIVITY_ACTIONS } from '../audit/audit.service.js';
import { HOME_BILLS } from '../groups/homeBills.js';
import { loadPeople } from '../people/people.routes.js';

export const inboxRouter = Router();

async function memberGroups(userId: string) {
  const memberships = await prisma.groupMember.findMany({
    where: { userId, group: { archivedAt: null } },
    select: { group: { select: { id: true, name: true, currency: true, kind: true } } },
  });
  return memberships.map((membership) => membership.group);
}

inboxRouter.get('/bills', async (req, res) => {
  const userId = authOf(req).user.id;
  const groups = await memberGroups(userId);
  const groupIds = groups.map((group) => group.id);
  const [drafts, people] = await Promise.all([
    groupIds.length === 0
      ? Promise.resolve([])
      : prisma.expense.findMany({
          where: { groupId: { in: groupIds }, state: 'DRAFT' },
          orderBy: { updatedAt: 'desc' },
          select: {
            id: true,
            description: true,
            expenseDate: true,
            draftParticipantIds: true,
            group: { select: { id: true, name: true, currency: true } },
          },
        }),
    loadPeople(userId),
  ]);

  res.json({
    drafts: drafts.map((draft) => ({
      id: draft.id,
      description: draft.description,
      expenseDate: draft.expenseDate.toISOString().slice(0, 10),
      people: draft.draftParticipantIds.length,
      groupId: draft.group.id,
      groupName: draft.group.name,
      currency: draft.group.currency,
    })),
    shares: people.flatMap((person) =>
      person.pieces
        .filter((piece) => piece.expenseId)
        .map((piece) => ({
          expenseId: piece.expenseId,
          description: piece.description,
          expenseDate: piece.expenseDate,
          amountPaise: piece.amountPaise,
          direction: piece.direction,
          groupId: piece.groupId,
          groupName: piece.groupName,
          currency: person.currency,
          personId: person.userId,
          personName: person.name,
        })),
    ),
  });
});

inboxRouter.get('/activity', async (req, res) => {
  const groups = await memberGroups(authOf(req).user.id);
  const groupIds = groups.map((group) => group.id);
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const events = await prisma.auditLog.findMany({
    where: { groupId: { in: groupIds }, action: { in: [...GROUP_ACTIVITY_ACTIONS] } },
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      groupId: true,
      metadata: true,
      createdAt: true,
      actor: { select: { id: true, name: true } },
      target: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 40,
  });
  const expenseIds = events.filter((event) => event.entityType === 'expense' && event.entityId).map((event) => event.entityId!);
  const settlementIds = events.filter((event) => event.entityType === 'settlement' && event.entityId).map((event) => event.entityId!);
  const [expenses, settlements] = await Promise.all([
    prisma.expense.findMany({ where: { id: { in: expenseIds } }, select: { id: true, description: true, amountPaise: true, groupId: true } }),
    prisma.settlement.findMany({
      where: { id: { in: settlementIds } },
      select: { id: true, amountPaise: true, groupId: true, fromUser: { select: { name: true } }, toUser: { select: { name: true } } },
    }),
  ]);
  const expenseById = new Map(expenses.map((expense) => [expense.id, expense]));
  const settlementById = new Map(settlements.map((settlement) => [settlement.id, settlement]));

  res.json({
    events: events.map((event) => {
      const meta = (event.metadata ?? {}) as Record<string, unknown>;
      const group = event.groupId ? groupById.get(event.groupId) : undefined;
      const expense = event.entityType === 'expense' && event.entityId ? expenseById.get(event.entityId) : undefined;
      const settlement = event.entityType === 'settlement' && event.entityId ? settlementById.get(event.entityId) : undefined;
      return {
        id: event.id,
        action: event.action,
        createdAt: event.createdAt,
        actor: event.actor ?? null,
        target: event.target ?? null,
        groupId: event.groupId,
        groupName: group?.name ?? 'A group',
        currency: group?.currency ?? 'INR',
        expense: expense ? { id: expense.id, description: expense.description, amountPaise: expense.amountPaise } : null,
        settlement: settlement
          ? { id: settlement.id, amountPaise: settlement.amountPaise, fromName: settlement.fromUser.name, toName: settlement.toUser.name }
          : null,
        role: typeof meta['role'] === 'string' ? meta['role'] : null,
        self: meta['self'] === true,
      };
    }),
  });
});

inboxRouter.get('/due', async (req, res) => {
  const userId = authOf(req).user.id;
  const groups = await memberGroups(userId);
  const groupIds = groups.map((group) => group.id);
  const promises = await prisma.paymentPromise.findMany({
    where: { groupId: { in: groupIds }, OR: [{ fromUserId: userId }, { toUserId: userId }] },
    orderBy: { dueOn: 'asc' },
    select: {
      id: true,
      dueOn: true,
      group: { select: { id: true, name: true, currency: true } },
      fromUser: { select: { id: true, name: true } },
      toUser: { select: { id: true, name: true } },
    },
  });
  res.json({
    promises: promises.map((promise) => ({
      id: promise.id,
      dueOn: promise.dueOn.toISOString().slice(0, 10),
      direction: promise.fromUser.id === userId ? 'you_pay' : 'they_pay',
      groupId: promise.group.id,
      groupName: promise.group.name,
      currency: promise.group.currency,
      personName: promise.fromUser.id === userId ? promise.toUser.name : promise.fromUser.name,
    })),
  });
});

inboxRouter.get('/trips', async (req, res) => {
  const userId = authOf(req).user.id;
  const groups = (await memberGroups(userId)).filter((group) => group.kind === 'TRIP');
  const rows =
    groups.length === 0
      ? []
      : await prisma.$queryRaw<Array<{ group_id: string; days: bigint; share: bigint }>>`
          SELECT e.group_id,
                 COUNT(DISTINCT e.expense_date)::bigint AS days,
                 COALESCE(SUM(s.share_paise), 0)::bigint AS share
            FROM expenses e
            LEFT JOIN expense_splits s ON s.expense_id = e.id AND s.user_id = ${userId}
           WHERE e.group_id IN (${Prisma.join(groups.map((group) => group.id))})
             AND e.state = 'POSTED'
           GROUP BY e.group_id
        `;
  const byGroup = new Map(rows.map((row) => [row.group_id, row]));
  res.json({
    trips: groups.map((group) => {
      const row = byGroup.get(group.id);
      const dayCount = Number(row?.days ?? 0);
      const yourSharePaise = Number(row?.share ?? 0);
      return {
        groupId: group.id,
        groupName: group.name,
        currency: group.currency,
        dayCount,
        yourSharePaise,
        perDayPaise: dayCount > 0 ? Math.round(yourSharePaise / dayCount) : 0,
      };
    }),
  });
});

inboxRouter.get('/home', async (req, res) => {
  const userId = authOf(req).user.id;
  const groups = (await memberGroups(userId)).filter((group) => group.kind === 'HOME');
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const expenses =
    groups.length === 0
      ? []
      : await prisma.expense.findMany({
          where: {
            groupId: { in: groups.map((group) => group.id) },
            state: 'POSTED',
            expenseDate: { gte: monthStart, lt: monthEnd },
          },
          select: { groupId: true, description: true, amountPaise: true },
        });

  res.json({
    month: monthStart.toISOString().slice(0, 7),
    homes: groups.map((group) => ({
      groupId: group.id,
      groupName: group.name,
      currency: group.currency,
      bills: HOME_BILLS.map((bill) => {
        const paidPaise = expenses
          .filter((expense) => expense.groupId === group.id && expense.description.trim().toLowerCase() === bill.name.toLowerCase())
          .reduce((sum, expense) => sum + expense.amountPaise, 0);
        return { name: bill.name, paidPaise, open: paidPaise === 0 };
      }),
    })),
  });
});
