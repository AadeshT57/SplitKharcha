// Pure balance calculations. Convention: positive = the member is owed money, negative = the member owes.

export type ExpenseForBalance = {
  paidById: string;
  amountPaise: number;
  splits: ReadonlyArray<{ userId: string; sharePaise: number }>;
};

export type SettlementForBalance = { fromUserId: string; toUserId: string; amountPaise: number };

export type Transfer = { fromUserId: string; toUserId: string; amountPaise: number };

export function computeNetBalances(
  memberIds: readonly string[],
  expenses: readonly ExpenseForBalance[],
  settlements: readonly SettlementForBalance[],
): Map<string, number> {
  const balances = new Map<string, number>(memberIds.map((id) => [id, 0]));
  const add = (userId: string, delta: number) => balances.set(userId, (balances.get(userId) ?? 0) + delta);

  for (const expense of expenses) {
    add(expense.paidById, expense.amountPaise);
    for (const split of expense.splits) add(split.userId, -split.sharePaise);
  }
  // A repayment from A to B reduces what A owes and what B is owed.
  for (const s of settlements) {
    add(s.fromUserId, s.amountPaise);
    add(s.toUserId, -s.amountPaise);
  }
  return balances;
}

/**
 * Suggests repayments that clear every balance. Greedily matches the largest debtor with the
 * largest creditor, which needs at most n-1 transfers (finding the true minimum is NP-hard).
 * Ties are broken by user id so the output is deterministic.
 */
export function simplifyDebts(balances: ReadonlyMap<string, number>): Transfer[] {
  const byAmountThenId = (a: { id: string; amount: number }, b: { id: string; amount: number }) =>
    b.amount - a.amount || a.id.localeCompare(b.id);

  const debtors = [...balances]
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, amount: -v }))
    .sort(byAmountThenId);
  const creditors = [...balances]
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, amount: v }))
    .sort(byAmountThenId);

  const transfers: Transfer[] = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const debtor = debtors[d]!;
    const creditor = creditors[c]!;
    const amount = Math.min(debtor.amount, creditor.amount);
    transfers.push({ fromUserId: debtor.id, toUserId: creditor.id, amountPaise: amount });
    debtor.amount -= amount;
    creditor.amount -= amount;
    if (debtor.amount === 0) d += 1;
    if (creditor.amount === 0) c += 1;
  }
  return transfers;
}
