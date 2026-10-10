import { dateOf, isoOf, nextOccurrence, todayIso } from '../../lib/dates.js';
import { logger } from '../../lib/logger.js';
import { prisma, type Tx } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { computeSplits, splitInputSchema } from '../finance/splits.js';

/** Split types a recurring series may use: ones that do not depend on per-occurrence item lists. */
export const recurringSplitSchema = splitInputSchema.refine((s) => s.type !== 'ITEMIZED', {
  message: 'Itemised bills cannot repeat. Use equal, exact, percentage or shares.',
});

/** Most occurrences one run will create for a series, so a long pause cannot flood a group. */
export const MAX_CATCH_UP = 12;

type RunSummary = { rulesProcessed: number; expensesCreated: number; paused: number };

/**
 * Creates every due occurrence (up to today) for active series. Safe to run concurrently and
 * repeatedly: each series is row-locked while processed, and (series, date) is unique.
 */
export async function runRecurringExpenses(options: { ruleId?: string; today?: string } = {}): Promise<RunSummary> {
  const today = options.today ?? todayIso();
  const due = await prisma.recurringExpense.findMany({
    where: { pausedAt: null, nextRunOn: { lte: dateOf(today) }, ...(options.ruleId ? { id: options.ruleId } : {}) },
    select: { id: true },
    take: 500,
  });

  const summary: RunSummary = { rulesProcessed: 0, expensesCreated: 0, paused: 0 };
  for (const { id } of due) {
    try {
      const result = await prisma.$transaction((tx) => processRule(tx, id, today));
      summary.rulesProcessed += 1;
      summary.expensesCreated += result.created;
      if (result.paused) summary.paused += 1;
    } catch (err) {
      logger.error({ err, recurringExpenseId: id }, 'Recurring expense run failed');
    }
  }
  return summary;
}

async function pause(tx: Tx, rule: { id: string; groupId: string }, reason: string) {
  await tx.recurringExpense.update({ where: { id: rule.id }, data: { pausedAt: new Date(), pauseReason: reason } });
  await audit({ action: AuditActions.RECURRING_PAUSED, entityType: 'recurring', entityId: rule.id, groupId: rule.groupId, metadata: { reason } }, tx);
}

async function processRule(tx: Tx, ruleId: string, today: string): Promise<{ created: number; paused: boolean }> {
  // Lock the group first (same order as every other financial write), then the series.
  const header = await tx.recurringExpense.findUnique({ where: { id: ruleId }, select: { groupId: true } });
  if (!header) return { created: 0, paused: false };
  const groupRows = await tx.$queryRaw<Array<{ archived_at: Date | null }>>`
    SELECT archived_at FROM groups WHERE id = ${header.groupId} FOR UPDATE`;
  // Archived groups are read-only: the series waits until the group is restored.
  if (!groupRows[0] || groupRows[0].archived_at) return { created: 0, paused: false };
  await tx.$queryRaw`SELECT id FROM recurring_expenses WHERE id = ${ruleId} FOR UPDATE`;

  const rule = await tx.recurringExpense.findUnique({ where: { id: ruleId } });
  if (!rule || rule.pausedAt || isoOf(rule.nextRunOn) > today) return { created: 0, paused: false };

  const parsed = recurringSplitSchema.safeParse(rule.split);
  let splits: ReturnType<typeof computeSplits> | null = null;
  if (parsed.success) {
    try {
      splits = computeSplits(rule.amountPaise, parsed.data);
    } catch {
      splits = null;
    }
  }
  if (!parsed.success || !splits) {
    await pause(tx, rule, 'The saved split is no longer valid');
    return { created: 0, paused: true };
  }
  const splitType = parsed.data.type;

  const involved = [...new Set([rule.paidById, ...splits.map((s) => s.userId)])];
  const memberCount = await tx.groupMember.count({ where: { groupId: rule.groupId, userId: { in: involved } } });
  if (memberCount !== involved.length) {
    await pause(tx, rule, 'Someone in this expense has left the group');
    return { created: 0, paused: true };
  }

  let next = isoOf(rule.nextRunOn);
  const end = rule.endDate ? isoOf(rule.endDate) : null;
  let created = 0;
  while (next <= today && (!end || next <= end) && created < MAX_CATCH_UP) {
    const expense = await tx.expense.create({
      data: {
        groupId: rule.groupId,
        description: rule.description,
        category: rule.category,
        notes: rule.notes,
        amountPaise: rule.amountPaise,
        paidById: rule.paidById,
        createdById: rule.createdById,
        expenseDate: dateOf(next),
        splitType,
        recurringExpenseId: rule.id,
        splits: { create: splits },
      },
      select: { id: true },
    });
    await audit(
      { action: AuditActions.RECURRING_EXPENSE_GENERATED, entityType: 'expense', entityId: expense.id, groupId: rule.groupId },
      tx,
    );
    created += 1;
    next = nextOccurrence(next, rule.frequency, rule.anchorDay);
  }

  const finished = end !== null && next > end;
  await tx.recurringExpense.update({
    where: { id: rule.id },
    data: {
      nextRunOn: dateOf(next),
      lastRunAt: created > 0 ? new Date() : rule.lastRunAt,
      ...(finished ? { pausedAt: new Date(), pauseReason: 'Finished: the end date has passed' } : {}),
    },
  });
  return { created, paused: false };
}