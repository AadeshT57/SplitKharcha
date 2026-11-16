import type { Tx } from '../../lib/prisma.js';

/** Moves a guest's money in one group onto the real account that claimed the invite. */
export async function claimGuest(tx: Tx, groupId: string, guestId: string, realUserId: string) {
  if (guestId === realUserId) return;

  await tx.expense.updateMany({ where: { groupId, paidById: guestId }, data: { paidById: realUserId } });
  await tx.expense.updateMany({ where: { groupId, createdById: guestId }, data: { createdById: realUserId } });

  const guestSplits = await tx.expenseSplit.findMany({
    where: { userId: guestId, expense: { groupId } },
    select: { expenseId: true, sharePaise: true, basisPoints: true, shares: true },
  });
  for (const split of guestSplits) {
    const key = { expenseId_userId: { expenseId: split.expenseId, userId: realUserId } };
    const existing = await tx.expenseSplit.findUnique({ where: key });
    if (existing) {
      await tx.expenseSplit.update({
        where: key,
        data: {
          sharePaise: existing.sharePaise + split.sharePaise,
          basisPoints: (existing.basisPoints ?? 0) + (split.basisPoints ?? 0) || null,
          shares: (existing.shares ?? 0) + (split.shares ?? 0) || null,
        },
      });
      await tx.expenseSplit.delete({ where: { expenseId_userId: { expenseId: split.expenseId, userId: guestId } } });
    } else {
      await tx.expenseSplit.update({
        where: { expenseId_userId: { expenseId: split.expenseId, userId: guestId } },
        data: { userId: realUserId },
      });
    }
  }

  const expenses = await tx.expense.findMany({ where: { groupId }, select: { id: true, items: true } });
  for (const expense of expenses) {
    if (!Array.isArray(expense.items)) continue;
    const items = expense.items.map((item) => {
      if (!item || typeof item !== 'object' || !('participantIds' in item)) return item;
      const ids = (item as { participantIds?: unknown }).participantIds;
      if (!Array.isArray(ids)) return item;
      const next = [...new Set(ids.map((id) => (id === guestId ? realUserId : id)))];
      return { ...item, participantIds: next };
    });
    await tx.expense.update({ where: { id: expense.id }, data: { items } });
  }

  await tx.settlement.updateMany({ where: { groupId, fromUserId: guestId }, data: { fromUserId: realUserId } });
  await tx.settlement.updateMany({ where: { groupId, toUserId: guestId }, data: { toUserId: realUserId } });
  await tx.settlement.updateMany({ where: { groupId, createdById: guestId }, data: { createdById: realUserId } });
  await tx.expenseComment.updateMany({ where: { authorId: guestId, expense: { groupId } }, data: { authorId: realUserId } });
  await tx.expenseAttachment.updateMany({ where: { uploadedById: guestId, expense: { groupId } }, data: { uploadedById: realUserId } });

  const guestPromises = await tx.paymentPromise.findMany({ where: { groupId, OR: [{ fromUserId: guestId }, { toUserId: guestId }] } });
  for (const promise of guestPromises) {
    const fromUserId = promise.fromUserId === guestId ? realUserId : promise.fromUserId;
    const toUserId = promise.toUserId === guestId ? realUserId : promise.toUserId;
    if (fromUserId === toUserId) {
      await tx.paymentPromise.delete({ where: { id: promise.id } });
      continue;
    }
    const clash = await tx.paymentPromise.findUnique({ where: { groupId_fromUserId_toUserId: { groupId, fromUserId, toUserId } } });
    if (clash && clash.id !== promise.id) await tx.paymentPromise.delete({ where: { id: promise.id } });
    else await tx.paymentPromise.update({ where: { id: promise.id }, data: { fromUserId, toUserId } });
  }

  await tx.groupMember.deleteMany({ where: { groupId, userId: guestId } });
  const remaining = await tx.groupMember.count({ where: { userId: guestId } });
  if (remaining === 0) {
    await tx.user.delete({ where: { id: guestId } }).catch(() => undefined);
  }
}
