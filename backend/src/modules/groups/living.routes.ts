import { Router } from 'express';
import { z } from 'zod';
import { badRequest, conflict } from '../../common/errors.js';
import { authOf, membershipOf, requireGroupPermission, requireWritableGroup } from '../../common/middleware/auth.js';
import { amountPaiseSchema, idParam, isoDateSchema, parseBody } from '../../common/validation.js';
import { env } from '../../config/env.js';
import { generateToken, hashToken } from '../../lib/crypto.js';
import { prisma } from '../../lib/prisma.js';
import { getSettings } from '../settings/settings.service.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { resolveExpense } from '../expenses/expense.service.js';
import { lockWritableGroup } from './groupLock.js';
import { HOME_BILL_NAMES, HOME_BILLS } from './homeBills.js';

export const livingRouter = Router({ mergeParams: true });

const posted = { state: 'POSTED' as const };

livingRouter.get('/overview', async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const group = await prisma.group.findUniqueOrThrow({
    where: { id: groupId },
    select: { kind: true, currency: true, members: { select: { userId: true, user: { select: { name: true } } } } },
  });
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const [tripRows, monthExpenses] = await Promise.all([
    prisma.$queryRaw<Array<{ days: bigint; share: bigint }>>`
      SELECT COUNT(DISTINCT e.expense_date)::bigint AS days,
             COALESCE(SUM(s.share_paise), 0)::bigint AS share
        FROM expenses e
        LEFT JOIN expense_splits s ON s.expense_id = e.id AND s.user_id = ${auth.user.id}
       WHERE e.group_id = ${groupId} AND e.state = 'POSTED'`,
    prisma.expense.findMany({
      where: { groupId, ...posted, expenseDate: { gte: monthStart, lt: monthEnd } },
      select: { description: true, paidById: true, amountPaise: true, splits: { select: { userId: true, sharePaise: true } } },
    }),
  ]);
  const days = Number(tripRows[0]?.days ?? 0);
  const yourShare = Number(tripRows[0]?.share ?? 0);
  const lines = new Map(group.members.map((m) => [m.userId, { userId: m.userId, name: m.user.name, paidPaise: 0, sharePaise: 0 }]));
  for (const expense of monthExpenses) {
    const payer = lines.get(expense.paidById);
    if (payer) payer.paidPaise += expense.amountPaise;
    for (const split of expense.splits) {
      const person = lines.get(split.userId);
      if (person) person.sharePaise += split.sharePaise;
    }
  }

  res.json({
    kind: group.kind,
    trip: group.kind === 'TRIP' ? { dayCount: days, yourSharePaise: yourShare, perDayPaise: days > 0 ? Math.round(yourShare / days) : 0 } : null,
    month:
      group.kind === 'HOME'
        ? {
            month: monthStart.toISOString().slice(0, 7),
            lines: [...lines.values()].map((line) => ({ ...line, netPaise: line.paidPaise - line.sharePaise })),
            bills: HOME_BILLS.map((bill) => {
              const paidPaise = monthExpenses
                .filter((expense) => expense.description.trim().toLowerCase() === bill.name.toLowerCase())
                .reduce((sum, expense) => sum + expense.amountPaise, 0);
              return { name: bill.name, category: bill.category, paidPaise, open: paidPaise === 0 };
            }),
          }
        : null,
  });
});

const guestSchema = z.object({ name: z.string().trim().min(1, 'Name is required').max(80) });

livingRouter.post('/guests', requireGroupPermission('members.manage'), requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const { name } = parseBody(guestSchema, req);
  const guest = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name,
        email: `guest-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@guest.splitkharcha.invalid`,
        isPlaceholder: true,
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        role: 'CUSTOMER',
      },
      select: { id: true, name: true },
    });
    await tx.groupMember.create({ data: { groupId, userId: user.id, role: 'MEMBER' } });
    await audit({ action: AuditActions.MEMBER_ADDED, actorId: auth.user.id, targetId: user.id, entityType: 'group', entityId: groupId, metadata: { guest: true }, req }, tx);
    return user;
  });
  res.status(201).json({ guest: { ...guest, isGuest: true } });
});

livingRouter.post('/guests/:userId/invite', requireGroupPermission('invitations.manage'), requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const userId = req.params['userId'];
  const guest = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId, userId: String(userId) } },
    select: { user: { select: { id: true, isPlaceholder: true } } },
  });
  if (!guest?.user.isPlaceholder) throw badRequest('NOT_A_GUEST', 'Only a guest can be claimed with an invite');
  const settings = await getSettings();
  const token = generateToken();
  const invitation = await prisma.invitation.create({
    data: {
      groupId,
      invitedById: auth.user.id,
      tokenHash: hashToken(token),
      maxUses: 1,
      placeholderUserId: guest.user.id,
      expiresAt: new Date(Date.now() + settings.invitationExpiryDays * 24 * 60 * 60 * 1000),
    },
    select: { id: true, expiresAt: true },
  });
  res.status(201).json({ invitation, inviteUrl: `${env.APP_URL}/invite?token=${encodeURIComponent(token)}` });
});

const promiseSchema = z.object({
  toUserId: idParam,
  dueOn: isoDateSchema,
});

livingRouter.put('/promises', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const body = parseBody(promiseSchema, req);
  if (body.toUserId === auth.user.id) throw badRequest('PROMISE_SELF', 'Choose the person you will pay');
  const recipient = await prisma.groupMember.findUnique({ where: { groupId_userId: { groupId, userId: body.toUserId } } });
  if (!recipient) throw badRequest('NOT_A_MEMBER', 'That person is not in this group');
  const promise = await prisma.paymentPromise.upsert({
    where: { groupId_fromUserId_toUserId: { groupId, fromUserId: auth.user.id, toUserId: body.toUserId } },
    create: { groupId, fromUserId: auth.user.id, toUserId: body.toUserId, dueOn: new Date(body.dueOn), createdById: auth.user.id },
    update: { dueOn: new Date(body.dueOn) },
    select: { dueOn: true, toUserId: true },
  });
  res.json({ promise: { toUserId: promise.toUserId, dueOn: promise.dueOn.toISOString().slice(0, 10) } });
});

const openBillSchema = z.object({
  participantIds: z.array(idParam).min(1, 'Choose who is here').max(100).optional(),
});

livingRouter.post('/bills', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const body = parseBody(openBillSchema, req);
  const members = await prisma.groupMember.findMany({ where: { groupId }, select: { userId: true } });
  const memberIds = new Set(members.map((member) => member.userId));
  const participantIds = [...new Set(body.participantIds ?? [...memberIds])];
  if (participantIds.length === 0 || participantIds.some((id) => !memberIds.has(id))) {
    throw badRequest('NOT_A_MEMBER', 'Everyone here needs to be in the group');
  }
  const expense = await prisma.expense.create({
    data: {
      groupId,
      description: 'Open bill',
      category: 'FOOD',
      amountPaise: 0,
      paidById: auth.user.id,
      createdById: auth.user.id,
      expenseDate: new Date(),
      splitType: 'ITEMIZED',
      state: 'DRAFT',
      items: [],
      draftParticipantIds: participantIds,
    },
    select: { id: true },
  });
  res.status(201).json({ expenseId: expense.id });
});

const homeBillSchema = z.object({
  name: z.enum(HOME_BILL_NAMES),
  amountPaise: amountPaiseSchema,
});

livingRouter.post('/home-bills', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const body = parseBody(homeBillSchema, req);
  const bill = HOME_BILLS.find((item) => item.name === body.name);
  if (!bill) throw badRequest('UNKNOWN_BILL', 'Choose rent, electricity, maid, or Wi-Fi');

  const expense = await prisma.$transaction(async (tx) => {
    const locked = await lockWritableGroup(tx, groupId);
    const group = await tx.group.findUniqueOrThrow({
      where: { id: groupId },
      select: { kind: true, members: { select: { userId: true } } },
    });
    if (group.kind !== 'HOME') throw badRequest('NOT_A_HOME', 'This checklist is for a home group');
    const now = new Date();
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const already = await tx.expense.findFirst({
      where: {
        groupId,
        state: 'POSTED',
        expenseDate: { gte: monthStart, lt: monthEnd },
        description: { equals: bill.name, mode: 'insensitive' },
      },
      select: { id: true },
    });
    if (already) throw conflict('ALREADY_PAID', `${bill.name} is already recorded this month`);
    const resolved = resolveExpense(
      { amountPaise: body.amountPaise, split: { type: 'EQUAL', participantIds: group.members.map((member) => member.userId) } },
      locked.currency,
    );
    const created = await tx.expense.create({
      data: {
        groupId,
        description: bill.name,
        category: bill.category,
        amountPaise: resolved.amountPaise,
        paidById: auth.user.id,
        createdById: auth.user.id,
        expenseDate: new Date(now.toISOString().slice(0, 10)),
        splitType: 'EQUAL',
        state: 'POSTED',
        splits: { create: resolved.splits },
      },
      select: { id: true },
    });
    await audit({ action: AuditActions.EXPENSE_CREATED, actorId: auth.user.id, entityType: 'expense', entityId: created.id, groupId, req }, tx);
    return created;
  });
  res.status(201).json({ expenseId: expense.id });
});

livingRouter.delete('/promises/:toUserId', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  await prisma.paymentPromise.deleteMany({
    where: { groupId, fromUserId: auth.user.id, toUserId: String(req.params['toUserId']) },
  });
  res.status(204).end();
});
