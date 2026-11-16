import { Router } from 'express';
import { authOf } from '../../common/middleware/auth.js';
import { prisma } from '../../lib/prisma.js';
import { simplifyDebts } from '../finance/balances.js';
import { netBalancesForGroups } from '../finance/balances.repository.js';

export const dashboardRouter = Router();

const MONTHS = 6;

function monthKeys(count: number): string[] {
  const now = new Date();
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    keys.push(d.toISOString().slice(0, 7));
  }
  return keys;
}

type GroupSummary = { id: string; name: string; archived: boolean; currency: string; netPaise: number };

function totalsFor(groups: GroupSummary[]) {
  const youAreOwedPaise = groups.reduce((acc, g) => acc + Math.max(0, g.netPaise), 0);
  const youOwePaise = groups.reduce((acc, g) => acc + Math.max(0, -g.netPaise), 0);
  return { youAreOwedPaise, youOwePaise, netPaise: youAreOwedPaise - youOwePaise };
}

/** Amounts in different currencies are never added together; the most-used currency leads the dashboard. */
function primaryCurrencyOf(groups: GroupSummary[]): string {
  const counts = new Map<string, number>();
  for (const g of groups) if (!g.archived) counts.set(g.currency, (counts.get(g.currency) ?? 0) + 1);
  if (counts.size === 0) for (const g of groups) counts.set(g.currency, (counts.get(g.currency) ?? 0) + 1);
  let best = 'INR';
  let bestCount = 0;
  for (const [currency, count] of counts) {
    if (count > bestCount || (count === bestCount && currency === 'INR')) {
      best = currency;
      bestCount = count;
    }
  }
  return best;
}

dashboardRouter.get('/', async (req, res) => {
  const auth = authOf(req);
  const userId = auth.user.id;

  const memberships = await prisma.groupMember.findMany({
    where: { userId },
    select: { group: { select: { id: true, name: true, archivedAt: true, currency: true } } },
  });
  const groupIds = memberships.map((m) => m.group.id);
  const balances = await netBalancesForGroups(groupIds);

  const groups: GroupSummary[] = memberships
    .map(({ group }) => ({
      id: group.id,
      name: group.name,
      archived: group.archivedAt !== null,
      currency: group.currency,
      netPaise: balances.get(group.id)?.get(userId) ?? 0,
    }))
    .sort((a, b) => Math.abs(b.netPaise) - Math.abs(a.netPaise));

  const currency = primaryCurrencyOf(groups);
  const primaryGroups = groups.filter((g) => g.currency === currency);
  const primaryIds = primaryGroups.map((g) => g.id);
  const otherCurrencies = [...new Set(groups.map((g) => g.currency))]
    .filter((c) => c !== currency)
    .sort()
    .map((c) => ({ currency: c, ...totalsFor(groups.filter((g) => g.currency === c)) }));

  const months = monthKeys(MONTHS);
  const since = new Date(`${months[0]}-01T00:00:00.000Z`);

  // Only groups the user currently belongs to: leaving a group removes access to its history.
  const monthlyRows = await prisma.$queryRaw<Array<{ month: string; share: bigint; paid: bigint }>>`
    SELECT to_char(e.expense_date, 'YYYY-MM') AS month,
           COALESCE(SUM(s.share_paise), 0)::bigint AS share,
           COALESCE(SUM(CASE WHEN e.paid_by_id = ${userId} THEN e.amount_paise ELSE 0 END), 0)::bigint AS paid
      FROM expenses e
      JOIN group_members gm ON gm.group_id = e.group_id AND gm.user_id = ${userId}
      LEFT JOIN expense_splits s ON s.expense_id = e.id AND s.user_id = ${userId}
     WHERE e.expense_date >= ${since}
       AND e.state = 'POSTED'
       AND e.group_id = ANY(${primaryIds}::text[])
       AND (s.user_id IS NOT NULL OR e.paid_by_id = ${userId})
     GROUP BY 1`;
  const byMonth = new Map(monthlyRows.map((r) => [r.month, r]));

  const categoryRows = await prisma.$queryRaw<Array<{ category: string | null; share: bigint }>>`
    SELECT e.category, SUM(s.share_paise)::bigint AS share
      FROM expense_splits s
      JOIN expenses e ON e.id = s.expense_id
      JOIN group_members gm ON gm.group_id = e.group_id AND gm.user_id = ${userId}
     WHERE s.user_id = ${userId} AND e.expense_date >= ${since}
       AND e.state = 'POSTED'
       AND e.group_id = ANY(${primaryIds}::text[])
     GROUP BY e.category
     ORDER BY share DESC`;

  const oweCandidates = groups
    .filter((g) => !g.archived)
    .flatMap((g) =>
      simplifyDebts(balances.get(g.id) ?? new Map()).flatMap((t) =>
        t.fromUserId === userId ? [{ groupId: g.id, groupName: g.name, currency: g.currency, toUserId: t.toUserId, amountPaise: t.amountPaise }] : [],
      ),
    )
    .sort((a, b) => b.amountPaise - a.amountPaise)
    .slice(0, 5);
  const people = oweCandidates.length
    ? await prisma.user.findMany({
        where: { id: { in: [...new Set(oweCandidates.map((o) => o.toUserId))] } },
        select: { id: true, name: true, upiId: true },
      })
    : [];
  const personById = new Map(people.map((p) => [p.id, p]));
  const youOwe = oweCandidates.map((o) => {
    const person = personById.get(o.toUserId);
    return { ...o, toName: person?.name ?? 'Someone', toUpiId: o.currency === 'INR' ? (person?.upiId ?? null) : null };
  });

  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1));
  const monthRows = await prisma.$queryRaw<Array<{ category: string | null; share: bigint }>>`
    SELECT e.category, SUM(s.share_paise)::bigint AS share
      FROM expense_splits s
      JOIN expenses e ON e.id = s.expense_id
      JOIN group_members gm ON gm.group_id = e.group_id AND gm.user_id = ${userId}
     WHERE s.user_id = ${userId} AND e.expense_date >= ${monthStart}
       AND e.state = 'POSTED'
       AND e.group_id = ANY(${primaryIds}::text[])
     GROUP BY e.category
     ORDER BY share DESC`;

  const awaitingYou = await prisma.settlement.findMany({
    where: { toUserId: userId, status: 'PENDING', group: { archivedAt: null, members: { some: { userId } } } },
    orderBy: { createdAt: 'desc' },
    take: 6,
    select: {
      id: true,
      amountPaise: true,
      group: { select: { id: true, name: true, currency: true } },
      fromUser: { select: { name: true } },
    },
  });

  const [openSinceRows, promises] = await Promise.all([
    groupIds.length === 0
      ? Promise.resolve([])
      : prisma.$queryRaw<Array<{ group_id: string; since: Date }>>`
          SELECT group_id, MIN(expense_date) AS since
            FROM expenses
           WHERE state = 'POSTED' AND group_id = ANY(${groupIds}::text[])
           GROUP BY group_id`,
    prisma.paymentPromise.findMany({
      where: { fromUserId: userId, group: { archivedAt: null } },
      select: { groupId: true, toUserId: true, dueOn: true },
    }),
  ]);
  const openSince = new Map(openSinceRows.map((row) => [row.group_id, row.since.toISOString().slice(0, 10)]));
  const dueOn = new Map(promises.map((p) => [`${p.groupId}:${p.toUserId}`, p.dueOn.toISOString().slice(0, 10)]));

  const recentExpenses = await prisma.expense.findMany({
    where: { groupId: { in: groupIds }, state: 'POSTED' },
    orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
    take: 8,
    select: {
      id: true,
      groupId: true,
      description: true,
      amountPaise: true,
      expenseDate: true,
      category: true,
      group: { select: { name: true, currency: true } },
      paidBy: { select: { id: true, name: true } },
      splits: { where: { userId }, select: { sharePaise: true } },
    },
  });

  res.json({
    currency,
    totals: { ...totalsFor(primaryGroups), groupCount: groups.length },
    otherCurrencies,
    groups,
    monthlySpending: months.map((month) => ({
      month,
      yourSharePaise: Number(byMonth.get(month)?.share ?? 0),
      youPaidPaise: Number(byMonth.get(month)?.paid ?? 0),
    })),
    categoryBreakdown: categoryRows.map((r) => ({ category: r.category ?? 'OTHER', yourSharePaise: Number(r.share) })),
    categoryThisMonth: monthRows.map((r) => ({ category: r.category ?? 'OTHER', yourSharePaise: Number(r.share) })),
    youOwe: youOwe.map((item) => ({
      ...item,
      openSince: openSince.get(item.groupId) ?? null,
      dueOn: dueOn.get(`${item.groupId}:${item.toUserId}`) ?? null,
    })),
    awaitingYou: awaitingYou.map((s) => ({
      id: s.id,
      groupId: s.group.id,
      groupName: s.group.name,
      currency: s.group.currency,
      fromName: s.fromUser.name,
      amountPaise: s.amountPaise,
    })),
    recentExpenses: recentExpenses.map((e) => ({
      id: e.id,
      groupId: e.groupId,
      groupName: e.group.name,
      currency: e.group.currency,
      description: e.description,
      category: e.category,
      amountPaise: e.amountPaise,
      expenseDate: e.expenseDate.toISOString().slice(0, 10),
      paidBy: e.paidBy,
      yourSharePaise: e.splits[0]?.sharePaise ?? 0,
    })),
  });
});
