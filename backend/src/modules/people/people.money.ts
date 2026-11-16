export type Direction = 'you_owe' | 'owes_you';

export type OpenBill = {
  expenseId: string;
  groupId: string;
  description: string;
  expenseDate: string;
  debtorId: string;
  creditorId: string;
  remainingPaise: number;
};

export type Piece = {
  groupId: string;
  groupName: string;
  direction: Direction;
  expenseId: string | null;
  description: string | null;
  expenseDate: string | null;
  amountPaise: number;
};

type ExpenseRow = {
  id: string;
  groupId: string;
  description: string;
  expenseDate: Date;
  createdAt: Date;
  paidById: string;
  splits: Array<{ userId: string; sharePaise: number }>;
  settlements: Array<{ fromUserId: string; toUserId: string; amountPaise: number }>;
};

/** Shares still open on a posted expense, after confirmed and pending payments toward that bill. */
export function openBillsFromExpenses(expenses: ExpenseRow[]): OpenBill[] {
  const bills: OpenBill[] = [];
  for (const expense of expenses) {
    for (const split of expense.splits) {
      if (split.userId === expense.paidById || split.sharePaise <= 0) continue;
      const paid = expense.settlements
        .filter((row) => row.fromUserId === split.userId && row.toUserId === expense.paidById)
        .reduce((sum, row) => sum + row.amountPaise, 0);
      const remaining = split.sharePaise - paid;
      if (remaining <= 0) continue;
      bills.push({
        expenseId: expense.id,
        groupId: expense.groupId,
        description: expense.description,
        expenseDate: expense.expenseDate.toISOString().slice(0, 10),
        debtorId: split.userId,
        creditorId: expense.paidById,
        remainingPaise: remaining,
      });
    }
  }
  return bills;
}

/** Break one group balance into the oldest open bills, then whatever is still unexplained. */
export function piecesForSlice(input: {
  groupId: string;
  groupName: string;
  direction: Direction;
  debtorId: string;
  creditorId: string;
  outstandingPaise: number;
  bills: OpenBill[];
}): Piece[] {
  let left = input.outstandingPaise;
  if (left <= 0) return [];
  const mine = input.bills
    .filter(
      (bill) =>
        bill.groupId === input.groupId &&
        bill.debtorId === input.debtorId &&
        bill.creditorId === input.creditorId &&
        bill.remainingPaise > 0,
    )
    .sort((a, b) => a.expenseDate.localeCompare(b.expenseDate) || a.expenseId.localeCompare(b.expenseId));
  const pieces: Piece[] = [];
  for (const bill of mine) {
    if (left <= 0) break;
    const amountPaise = Math.min(bill.remainingPaise, left);
    pieces.push({
      groupId: input.groupId,
      groupName: input.groupName,
      direction: input.direction,
      expenseId: bill.expenseId,
      description: bill.description,
      expenseDate: bill.expenseDate,
      amountPaise,
    });
    left -= amountPaise;
  }
  if (left > 0) {
    pieces.push({
      groupId: input.groupId,
      groupName: input.groupName,
      direction: input.direction,
      expenseId: null,
      description: null,
      expenseDate: null,
      amountPaise: left,
    });
  }
  return pieces;
}

export function pieceKey(piece: { groupId: string; expenseId: string | null; direction: Direction }) {
  return `${piece.groupId}:${piece.expenseId ?? ''}:${piece.direction}`;
}

/** Spend a payment on pieces from oldest to newest. */
export function allocateOldest(pieces: Piece[], amountPaise: number): Piece[] {
  let left = amountPaise;
  const allocated: Piece[] = [];
  for (const piece of pieces) {
    if (left <= 0) break;
    const amountPaiseForPiece = Math.min(piece.amountPaise, left);
    if (amountPaiseForPiece <= 0) continue;
    allocated.push({ ...piece, amountPaise: amountPaiseForPiece });
    left -= amountPaiseForPiece;
  }
  return allocated;
}

export function allocateSelected(pieces: Piece[], keys: ReadonlySet<string>, amountPaise: number) {
  const chosen = pieces.filter((piece) => keys.has(pieceKey(piece)));
  const cap = chosen.reduce((sum, piece) => sum + piece.amountPaise, 0);
  if (amountPaise > cap) return { allocations: [] as Piece[], cap };
  return { allocations: allocateOldest(chosen, amountPaise), cap };
}

/** Of the latest shared bills, how many the signed-in person paid. */
export function frontingBetween(
  userId: string,
  otherId: string,
  expenses: Array<{ expenseDate: Date; createdAt: Date; paidById: string; splits: Array<{ userId: string; sharePaise: number }> }>,
) {
  const together = expenses
    .filter((expense) => {
      const ids = new Set<string>([expense.paidById]);
      for (const split of expense.splits) if (split.sharePaise > 0) ids.add(split.userId);
      return ids.has(userId) && ids.has(otherId);
    })
    .sort((a, b) => b.expenseDate.getTime() - a.expenseDate.getTime() || b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 10);
  if (together.length === 0) return null;
  return { youPaid: together.filter((expense) => expense.paidById === userId).length, together: together.length };
}
