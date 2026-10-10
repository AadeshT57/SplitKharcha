import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { GROUP_ACTIVITY_ACTIONS } from '../audit/audit.service.js';

export const activityQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(25),
});

/**
 * A group's activity feed, built from audit events tagged with the group.
 * Only member-visible details are returned: no IP addresses and no raw metadata. Expense and
 * repayment details are looked up live, so they reflect the current record (or show as deleted).
 */
export async function groupActivity(groupId: string, q: z.infer<typeof activityQuerySchema>) {
  const where = { groupId, action: { in: [...GROUP_ACTIVITY_ACTIONS] } };
  const [events, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      select: {
        id: true,
        action: true,
        entityType: true,
        entityId: true,
        metadata: true,
        createdAt: true,
        actor: { select: { id: true, name: true } },
        target: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.auditLog.count({ where }),
  ]);

  const expenseIds = events.filter((e) => e.entityType === 'expense' && e.entityId).map((e) => e.entityId!);
  const settlementIds = events.filter((e) => e.entityType === 'settlement' && e.entityId).map((e) => e.entityId!);
  const [expenses, settlements] = await Promise.all([
    prisma.expense.findMany({ where: { id: { in: expenseIds }, groupId }, select: { id: true, description: true, amountPaise: true } }),
    prisma.settlement.findMany({
      where: { id: { in: settlementIds }, groupId },
      select: { id: true, amountPaise: true, fromUser: { select: { name: true } }, toUser: { select: { name: true } } },
    }),
  ]);
  const expenseById = new Map(expenses.map((e) => [e.id, e]));
  const settlementById = new Map(settlements.map((s) => [s.id, s]));

  return {
    events: events.map((e) => {
      const meta = (e.metadata ?? {}) as Record<string, unknown>;
      const expense = e.entityType === 'expense' && e.entityId ? expenseById.get(e.entityId) : undefined;
      const settlement = e.entityType === 'settlement' && e.entityId ? settlementById.get(e.entityId) : undefined;
      return {
        id: e.id,
        action: e.action,
        createdAt: e.createdAt,
        // Generated recurring expenses have no human actor.
        actor: e.actor ?? null,
        target: e.target ?? null,
        expense: expense ? { id: expense.id, description: expense.description, amountPaise: expense.amountPaise } : null,
        settlement: settlement
          ? { id: settlement.id, amountPaise: settlement.amountPaise, fromName: settlement.fromUser.name, toName: settlement.toUser.name }
          : null,
        role: typeof meta['role'] === 'string' ? meta['role'] : null,
        self: meta['self'] === true,
      };
    }),
    pagination: { page: q.page, pageSize: q.pageSize, total, totalPages: Math.max(1, Math.ceil(total / q.pageSize)) },
  };
}
