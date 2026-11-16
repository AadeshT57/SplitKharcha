import { prisma, type Tx } from '../../lib/prisma.js';

type Row = { group_id: string; user_id: string; net: bigint };

/**
 * Net balance per (group, user) aggregated in PostgreSQL.
 * Same convention as computeNetBalances: positive = owed money, negative = owes money.
 * Only repayments the recipient has confirmed count.
 */
export async function netBalancesForGroups(
  groupIds: string[],
  db: Tx | typeof prisma = prisma,
): Promise<Map<string, Map<string, number>>> {
  const result = new Map<string, Map<string, number>>(groupIds.map((id) => [id, new Map()]));
  if (groupIds.length === 0) return result;

  const rows = await db.$queryRaw<Row[]>`
    WITH entries AS (
      SELECT e.group_id, e.paid_by_id AS user_id, e.amount_paise::bigint AS delta
        FROM expenses e
       WHERE e.group_id = ANY(${groupIds}::text[])
         AND e.state = 'POSTED'
      UNION ALL
      SELECT e.group_id, s.user_id, -s.share_paise::bigint
        FROM expense_splits s JOIN expenses e ON e.id = s.expense_id
       WHERE e.group_id = ANY(${groupIds}::text[])
         AND e.state = 'POSTED'
      UNION ALL
      SELECT st.group_id, st.from_user_id, st.amount_paise::bigint
        FROM settlements st WHERE st.group_id = ANY(${groupIds}::text[]) AND st.status = 'CONFIRMED'
      UNION ALL
      SELECT st.group_id, st.to_user_id, -st.amount_paise::bigint
        FROM settlements st WHERE st.group_id = ANY(${groupIds}::text[]) AND st.status = 'CONFIRMED'
    )
    SELECT group_id, user_id, SUM(delta)::bigint AS net
      FROM entries
     GROUP BY group_id, user_id`;

  for (const row of rows) {
    result.get(row.group_id)?.set(row.user_id, Number(row.net));
  }
  return result;
}

export async function netBalancesForGroup(groupId: string, db: Tx | typeof prisma = prisma): Promise<Map<string, number>> {
  return (await netBalancesForGroups([groupId], db)).get(groupId) ?? new Map();
}
