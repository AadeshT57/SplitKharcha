import { conflict, forbidden, notFound } from '../../common/errors.js';
import type { Tx } from '../../lib/prisma.js';

/**
 * Serialises financial writes within one group (expenses, settlements, membership removal,
 * currency changes) by locking the group row until the surrounding transaction ends. Re-checks
 * archive state under the lock so a concurrent archive cannot be bypassed. When the caller
 * computed amounts in a specific currency, pass it so a concurrent currency change is detected.
 */
export async function lockWritableGroup(tx: Tx, groupId: string, expectedCurrency?: string): Promise<{ currency: string }> {
  const rows = await tx.$queryRaw<Array<{ archived_at: Date | null; currency: string }>>`
    SELECT archived_at, currency FROM groups WHERE id = ${groupId} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw notFound('Group not found');
  if (row.archived_at) throw forbidden('This group is archived. Restore it to make changes.', 'GROUP_ARCHIVED');
  if (expectedCurrency && row.currency !== expectedCurrency) {
    throw conflict('CURRENCY_CHANGED', 'The group currency changed. Reload and try again.');
  }
  return { currency: row.currency };
}

/** Membership must be re-validated inside the lock: it may have changed since the middleware ran. */
export async function assertActiveMembers(tx: Tx, groupId: string, userIds: Iterable<string>): Promise<void> {
  const ids = [...new Set(userIds)];
  const count = await tx.groupMember.count({ where: { groupId, userId: { in: ids } } });
  if (count !== ids.length) {
    throw forbidden('Everyone involved must be a current member of this group', 'NOT_GROUP_MEMBER');
  }
}
