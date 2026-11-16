import { Router } from 'express';
import { z } from 'zod';
import { badRequest } from '../../common/errors.js';
import { authOf } from '../../common/middleware/auth.js';
import { amountPaiseSchema, idParam, isoDateSchema, parseBody } from '../../common/validation.js';
import { formatMoney } from '../../lib/currency.js';
import { prisma } from '../../lib/prisma.js';
import { runInBackground } from '../../lib/background.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { emailService } from '../email/email.service.js';
import { simplifyDebts } from '../finance/balances.js';
import { netBalancesForGroups } from '../finance/balances.repository.js';
import { assertActiveMembers, lockWritableGroup } from '../groups/groupLock.js';
import { allocateOldest, allocateSelected, frontingBetween, openBillsFromExpenses, pieceKey, piecesForSlice, type Direction, type Piece } from './people.money.js';

export const peopleRouter = Router();

type Slice = {
  groupId: string;
  groupName: string;
  currency: string;
  amountPaise: number;
  direction: Direction;
  openSince: string | null;
  dueOn: string | null;
};

type Person = {
  userId: string;
  name: string;
  isGuest: boolean;
  upiId: string | null;
  currency: string;
  netPaise: number;
  groups: Slice[];
  pieces: Piece[];
  fronting: { youPaid: number; together: number } | null;
};

const paySchema = z.object({
  currency: z.string().trim().length(3),
  amountPaise: amountPaiseSchema,
  settledOn: isoDateSchema.optional(),
  mode: z.enum(['oldest', 'selected']),
  bills: z
    .array(
      z.object({
        groupId: idParam,
        expenseId: idParam.nullish(),
        direction: z.enum(['you_owe', 'owes_you']),
      }),
    )
    .max(40)
    .optional(),
});

peopleRouter.get('/', async (req, res) => {
  const userId = authOf(req).user.id;
  const people = await loadPeople(userId);
  res.json({ people });
});

peopleRouter.post('/:userId/payments', async (req, res) => {
  const auth = authOf(req);
  const otherId = String(req.params['userId']);
  if (!idParam.safeParse(otherId).success) throw badRequest('INVALID_ID', 'That person could not be found');
  const body = parseBody(paySchema, req);
  const people = await loadPeople(auth.user.id);
  const person = people.find((row) => row.userId === otherId && row.currency === body.currency);
  if (!person || person.netPaise === 0) throw badRequest('NOTHING_OPEN', 'There is nothing left to record with this person');

  const direction: Direction = person.netPaise < 0 ? 'you_owe' : 'owes_you';
  const pieces = person.pieces.filter((piece) => piece.direction === direction);
  const settledOn = body.settledOn ?? new Date().toISOString().slice(0, 10);

  let allocations: Piece[];
  if (body.mode === 'selected') {
    const keys = new Set((body.bills ?? []).map((bill) => pieceKey({ groupId: bill.groupId, expenseId: bill.expenseId ?? null, direction: bill.direction })));
    if (keys.size === 0) throw badRequest('PICK_BILLS', 'Choose the bills this payment covers');
    const selected = allocateSelected(pieces, keys, body.amountPaise);
    if (body.amountPaise > selected.cap) {
      throw badRequest('TOO_MUCH', `That's more than the bills you picked. They add up to ${formatMoney(selected.cap, body.currency)}.`);
    }
    allocations = selected.allocations;
  } else {
    allocations = allocateOldest(pieces, body.amountPaise);
  }
  if (allocations.length === 0) throw badRequest('NOTHING_OPEN', 'A payment is already waiting to be confirmed');

  const fromUserId = direction === 'you_owe' ? auth.user.id : otherId;
  const toUserId = direction === 'you_owe' ? otherId : auth.user.id;
  const recordedByRecipient = toUserId === auth.user.id;
  const now = new Date();
  const groupIds = [...new Set(allocations.map((piece) => piece.groupId))].sort();

  const created = await prisma.$transaction(async (tx) => {
    for (const groupId of groupIds) {
      await lockWritableGroup(tx, groupId);
      await assertActiveMembers(tx, groupId, [fromUserId, toUserId]);
    }
    const rows = [];
    for (const piece of allocations) {
      const settlement = await tx.settlement.create({
        data: {
          groupId: piece.groupId,
          fromUserId,
          toUserId,
          amountPaise: piece.amountPaise,
          settledOn: new Date(settledOn),
          method: 'OTHER',
          note: piece.description ? piece.description.slice(0, 140) : 'Recorded from People',
          expenseId: piece.expenseId,
          status: recordedByRecipient ? 'CONFIRMED' : 'PENDING',
          ...(recordedByRecipient ? { respondedAt: now, respondedById: auth.user.id } : {}),
          createdById: auth.user.id,
        },
        select: { id: true, groupId: true, amountPaise: true, status: true },
      });
      await audit(
        {
          action: AuditActions.SETTLEMENT_RECORDED,
          actorId: auth.user.id,
          entityType: 'settlement',
          entityId: settlement.id,
          groupId: piece.groupId,
          metadata: { status: settlement.status, method: 'OTHER', fromPeople: true },
          req,
        },
        tx,
      );
      rows.push(settlement);
    }
    return rows;
  });

  const recordedPaise = created.reduce((sum, row) => sum + row.amountPaise, 0);
  if (!recordedByRecipient && !person.isGuest) {
    const other = await prisma.user.findUnique({ where: { id: otherId }, select: { email: true, name: true, isPlaceholder: true } });
    if (other && !other.isPlaceholder) {
      for (const row of created) {
        const groupName = allocations.find((piece) => piece.groupId === row.groupId)?.groupName ?? 'a group';
        runInBackground(
          emailService.sendRepaymentToConfirm(other.email, {
            recipientName: other.name,
            payerName: auth.user.name,
            groupName,
            groupId: row.groupId,
            amountMinor: row.amountPaise,
            currency: body.currency,
            method: 'OTHER',
            settledOn,
            reference: null,
          }),
          'People payment email failed',
        );
      }
    }
  }

  res.status(201).json({
    recordedPaise,
    unappliedPaise: body.amountPaise - recordedPaise,
    settlementCount: created.length,
    status: recordedByRecipient ? 'CONFIRMED' : 'PENDING',
  });
});

export async function loadPeople(userId: string): Promise<Person[]> {
  const memberships = await prisma.groupMember.findMany({
    where: { userId, group: { archivedAt: null } },
    select: { group: { select: { id: true, name: true, currency: true } } },
  });
  const groups = memberships.map((membership) => membership.group);
  const groupIds = groups.map((group) => group.id);
  const groupById = new Map(groups.map((group) => [group.id, group]));
  const balances = await netBalancesForGroups(groupIds);

  const rawSlices: Array<Slice & { otherUserId: string }> = [];
  for (const group of groups) {
    for (const transfer of simplifyDebts(balances.get(group.id) ?? new Map())) {
      const youOwe = transfer.fromUserId === userId;
      const theyOwe = transfer.toUserId === userId;
      if (!youOwe && !theyOwe) continue;
      rawSlices.push({
        otherUserId: youOwe ? transfer.toUserId : transfer.fromUserId,
        groupId: group.id,
        groupName: group.name,
        currency: group.currency,
        amountPaise: transfer.amountPaise,
        direction: youOwe ? 'you_owe' : 'owes_you',
        openSince: null,
        dueOn: null,
      });
    }
  }

  const otherIds = [...new Set(rawSlices.map((slice) => slice.otherUserId))];
  const [users, dates, promises, expenses, pending] = await Promise.all([
    otherIds.length === 0
      ? Promise.resolve([])
      : prisma.user.findMany({ where: { id: { in: otherIds } }, select: { id: true, name: true, upiId: true, isPlaceholder: true } }),
    groupIds.length === 0
      ? Promise.resolve([])
      : prisma.$queryRaw<Array<{ group_id: string; since: Date }>>`
          SELECT group_id, MIN(expense_date) AS since FROM expenses
           WHERE state = 'POSTED' AND group_id = ANY(${groupIds}::text[])
           GROUP BY group_id`,
    prisma.paymentPromise.findMany({
      where: { groupId: { in: groupIds }, OR: [{ fromUserId: userId }, { toUserId: userId }] },
      select: { groupId: true, fromUserId: true, toUserId: true, dueOn: true },
    }),
    groupIds.length === 0
      ? Promise.resolve([])
      : prisma.expense.findMany({
          where: { groupId: { in: groupIds }, state: 'POSTED' },
          orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
          select: {
            id: true,
            groupId: true,
            description: true,
            expenseDate: true,
            createdAt: true,
            paidById: true,
            splits: { select: { userId: true, sharePaise: true } },
            settlements: {
              where: { status: { in: ['CONFIRMED', 'PENDING'] } },
              select: { fromUserId: true, toUserId: true, amountPaise: true },
            },
          },
        }),
    prisma.settlement.findMany({
      where: { groupId: { in: groupIds }, status: 'PENDING', OR: [{ fromUserId: userId }, { toUserId: userId }] },
      select: { groupId: true, fromUserId: true, toUserId: true, amountPaise: true },
    }),
  ]);

  const sinceByGroup = new Map(dates.map((row) => [row.group_id, row.since.toISOString().slice(0, 10)]));
  const dueBy = new Map(promises.map((promise) => [`${promise.groupId}:${promise.fromUserId}:${promise.toUserId}`, promise.dueOn.toISOString().slice(0, 10)]));
  const userById = new Map(users.map((user) => [user.id, user]));
  const bills = openBillsFromExpenses(expenses);
  const byPerson = new Map<string, Person>();

  for (const slice of rawSlices) {
    const person = userById.get(slice.otherUserId);
    const youOwe = slice.direction === 'you_owe';
    const debtorId = youOwe ? userId : slice.otherUserId;
    const creditorId = youOwe ? slice.otherUserId : userId;
    const pendingPaise = pending
      .filter((row) => row.groupId === slice.groupId && row.fromUserId === debtorId && row.toUserId === creditorId)
      .reduce((sum, row) => sum + row.amountPaise, 0);
    const dueOn = dueBy.get(`${slice.groupId}:${debtorId}:${creditorId}`) ?? null;
    const groupSlice: Slice = {
      groupId: slice.groupId,
      groupName: slice.groupName,
      currency: slice.currency,
      amountPaise: slice.amountPaise,
      direction: slice.direction,
      openSince: sinceByGroup.get(slice.groupId) ?? null,
      dueOn,
    };
    const key = `${slice.otherUserId}:${slice.currency}`;
    const current = byPerson.get(key) ?? {
      userId: slice.otherUserId,
      name: person?.name ?? 'Someone',
      isGuest: person?.isPlaceholder ?? false,
      upiId: slice.currency === 'INR' ? (person?.upiId ?? null) : null,
      currency: slice.currency,
      netPaise: 0,
      groups: [],
      pieces: [],
      fronting: frontingBetween(userId, slice.otherUserId, expenses),
    };
    current.netPaise += youOwe ? -slice.amountPaise : slice.amountPaise;
    current.groups.push(groupSlice);
    const groupName = groupById.get(slice.groupId)?.name ?? slice.groupName;
    current.pieces.push(
      ...piecesForSlice({
        groupId: slice.groupId,
        groupName,
        direction: slice.direction,
        debtorId,
        creditorId,
        outstandingPaise: Math.max(0, slice.amountPaise - pendingPaise),
        bills,
      }),
    );
    byPerson.set(key, current);
  }

  return [...byPerson.values()].sort((a, b) => Math.abs(b.netPaise) - Math.abs(a.netPaise) || a.name.localeCompare(b.name));
}
