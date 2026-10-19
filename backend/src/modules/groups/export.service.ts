import { z } from 'zod';
import { minorToDecimal } from '../../lib/currency.js';
import { prisma } from '../../lib/prisma.js';
import { simplifyDebts } from '../finance/balances.js';
import { netBalancesForGroup } from '../finance/balances.repository.js';

export const exportQuerySchema = z.object({ kind: z.enum(['expenses', 'settlements']).default('expenses') });

const MAX_EXPORT_ROWS = 5000;

/** Quotes a CSV cell and neutralises spreadsheet formulas (CSV injection). */
export function csvCell(value: string | number | null | undefined): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const toCsv = (rows: Array<Array<string | number | null | undefined>>) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');

function slug(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'group';
}

export async function buildGroupCsv(groupId: string, kind: 'expenses' | 'settlements') {
  const group = await prisma.group.findUniqueOrThrow({ where: { id: groupId }, select: { name: true, currency: true } });
  const date = new Date().toISOString().slice(0, 10);
  const fileName = `splitkharcha-${slug(group.name)}-${kind}-${date}.csv`;
  const money = (minor: number) => minorToDecimal(minor, group.currency);

  if (kind === 'settlements') {
    const settlements = await prisma.settlement.findMany({
      where: { groupId },
      orderBy: [{ settledOn: 'asc' }, { createdAt: 'asc' }],
      take: MAX_EXPORT_ROWS,
      select: {
        settledOn: true,
        amountPaise: true,
        note: true,
        method: true,
        reference: true,
        status: true,
        fromUser: { select: { name: true } },
        toUser: { select: { name: true } },
        createdBy: { select: { name: true } },
      },
    });
    const rows = [
      ['Date', 'From', 'To', 'Amount', 'Currency', 'Status', 'Method', 'Reference', 'Note', 'Recorded by'],
      ...settlements.map((s) => [
        s.settledOn.toISOString().slice(0, 10),
        s.fromUser.name,
        s.toUser.name,
        money(s.amountPaise),
        group.currency,
        s.status,
        s.method,
        s.reference,
        s.note,
        s.createdBy.name,
      ]),
    ];
    return { fileName, csv: toCsv(rows) };
  }

  const expenses = await prisma.expense.findMany({
    where: { groupId },
    orderBy: [{ expenseDate: 'asc' }, { createdAt: 'asc' }],
    take: MAX_EXPORT_ROWS,
    select: {
      expenseDate: true,
      description: true,
      category: true,
      amountPaise: true,
      splitType: true,
      notes: true,
      originalCurrency: true,
      originalAmountMinor: true,
      exchangeRate: true,
      paidBy: { select: { name: true } },
      splits: { select: { userId: true, sharePaise: true, user: { select: { name: true } } } },
    },
  });

  // One share column per person who appears in any split, in first-seen order.
  const people = new Map<string, string>();
  for (const e of expenses) for (const s of e.splits) if (!people.has(s.userId)) people.set(s.userId, s.user.name);
  const personIds = [...people.keys()];

  const rows = [
    [
      'Date',
      'Description',
      'Category',
      'Paid by',
      'Amount',
      'Currency',
      'Split type',
      'Original amount',
      'Original currency',
      'Exchange rate',
      'Notes',
      ...personIds.map((id) => `Share: ${people.get(id)}`),
    ],
    ...expenses.map((e) => {
      const share = new Map(e.splits.map((s) => [s.userId, s.sharePaise]));
      return [
        e.expenseDate.toISOString().slice(0, 10),
        e.description,
        e.category,
        e.paidBy.name,
        money(e.amountPaise),
        group.currency,
        e.splitType,
        e.originalCurrency && e.originalAmountMinor !== null ? minorToDecimal(e.originalAmountMinor, e.originalCurrency) : null,
        e.originalCurrency,
        e.exchangeRate?.toString() ?? null,
        e.notes,
        ...personIds.map((id) => (share.has(id) ? money(share.get(id)!) : null)),
      ];
    }),
  ];
  return { fileName, csv: toCsv(rows) };
}

/** Everything a printable statement needs, in one response. */
export async function buildGroupReport(groupId: string) {
  const [group, balances, expenses, settlements] = await Promise.all([
    prisma.group.findUniqueOrThrow({
      where: { id: groupId },
      select: {
        id: true,
        name: true,
        description: true,
        currency: true,
        createdAt: true,
        archivedAt: true,
        members: { select: { role: true, user: { select: { id: true, name: true } } }, orderBy: { joinedAt: 'asc' } },
      },
    }),
    netBalancesForGroup(groupId),
    prisma.expense.findMany({
      where: { groupId },
      orderBy: [{ expenseDate: 'asc' }, { createdAt: 'asc' }],
      take: MAX_EXPORT_ROWS,
      select: { id: true, expenseDate: true, description: true, category: true, amountPaise: true, splitType: true, paidBy: { select: { name: true } } },
    }),
    // The statement lists only repayments that count towards the balances above.
    prisma.settlement.findMany({
      where: { groupId, status: 'CONFIRMED' },
      orderBy: [{ settledOn: 'asc' }, { createdAt: 'asc' }],
      take: MAX_EXPORT_ROWS,
      select: { id: true, settledOn: true, amountPaise: true, fromUser: { select: { name: true } }, toUser: { select: { name: true } } },
    }),
  ]);

  for (const m of group.members) if (!balances.has(m.user.id)) balances.set(m.user.id, 0);
  const extraIds = [...balances.keys()].filter((id) => !group.members.some((m) => m.user.id === id));
  const formerMembers = extraIds.length
    ? await prisma.user.findMany({ where: { id: { in: extraIds } }, select: { id: true, name: true } })
    : [];
  const nameOf = new Map([...group.members.map((m) => [m.user.id, m.user.name] as const), ...formerMembers.map((u) => [u.id, u.name] as const)]);

  return {
    group: { id: group.id, name: group.name, description: group.description, currency: group.currency, createdAt: group.createdAt, archived: group.archivedAt !== null },
    generatedAt: new Date(),
    totals: {
      expensesPaise: expenses.reduce((a, e) => a + e.amountPaise, 0),
      expenseCount: expenses.length,
      settlementsPaise: settlements.reduce((a, s) => a + s.amountPaise, 0),
      settlementCount: settlements.length,
    },
    balances: [...balances]
      .map(([userId, netPaise]) => ({ userId, name: nameOf.get(userId) ?? 'Former member', netPaise }))
      .sort((a, b) => b.netPaise - a.netPaise || a.name.localeCompare(b.name)),
    suggestedTransfers: simplifyDebts(balances).map((t) => ({
      ...t,
      fromName: nameOf.get(t.fromUserId) ?? 'Former member',
      toName: nameOf.get(t.toUserId) ?? 'Former member',
    })),
    expenses: expenses.map((e) => ({
      id: e.id,
      expenseDate: e.expenseDate.toISOString().slice(0, 10),
      description: e.description,
      category: e.category,
      amountPaise: e.amountPaise,
      splitType: e.splitType,
      paidByName: e.paidBy.name,
    })),
    settlements: settlements.map((s) => ({
      id: s.id,
      settledOn: s.settledOn.toISOString().slice(0, 10),
      amountPaise: s.amountPaise,
      fromName: s.fromUser.name,
      toName: s.toUser.name,
    })),
  };
}
