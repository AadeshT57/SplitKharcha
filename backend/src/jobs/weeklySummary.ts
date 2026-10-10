import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { emailService } from '../modules/email/email.service.js';
import { netBalancesForGroups } from '../modules/finance/balances.repository.js';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const BATCH = 200;

/**
 * Emails opted-in customers a summary of their balances once a week. Each user is "claimed"
 * with a conditional update before sending, so concurrent runs never send twice.
 */
export async function runWeeklySummaries(now: Date = new Date()): Promise<{ sent: number; skipped: number }> {
  const cutoff = new Date(now.getTime() - WEEK_MS);
  const candidates = await prisma.user.findMany({
    where: {
      role: 'CUSTOMER',
      status: 'ACTIVE',
      deletedAt: null,
      weeklySummary: true,
      OR: [{ lastWeeklySummaryAt: { lte: cutoff } }, { lastWeeklySummaryAt: null, createdAt: { lte: cutoff } }],
    },
    select: { id: true, name: true, email: true },
    take: BATCH,
  });

  let sent = 0;
  let skipped = 0;
  for (const user of candidates) {
    const claimed = await prisma.user.updateMany({
      where: { id: user.id, OR: [{ lastWeeklySummaryAt: null }, { lastWeeklySummaryAt: { lte: cutoff } }] },
      data: { lastWeeklySummaryAt: now },
    });
    if (claimed.count !== 1) continue;

    const memberships = await prisma.groupMember.findMany({
      where: { userId: user.id, group: { archivedAt: null } },
      select: { group: { select: { id: true, name: true, currency: true } } },
    });
    const groupIds = memberships.map((m) => m.group.id);
    const [balances, newExpenses] = await Promise.all([
      netBalancesForGroups(groupIds),
      prisma.expense.count({ where: { groupId: { in: groupIds }, createdAt: { gt: cutoff } } }),
    ]);
    const lines = memberships
      .map(({ group }) => ({ groupName: group.name, currency: group.currency, netMinor: balances.get(group.id)?.get(user.id) ?? 0 }))
      .filter((l) => l.netMinor !== 0);

    // Nothing to say: no balances outstanding and no activity.
    if (lines.length === 0 && newExpenses === 0) {
      skipped += 1;
      continue;
    }
    const ok = await emailService.sendWeeklySummary(user.email, { name: user.name, lines, newExpenses });
    if (ok) sent += 1;
    else logger.warn({ userId: user.id }, 'Weekly summary email failed');
  }
  return { sent, skipped };
}
