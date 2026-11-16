import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, Money, PaginationControls, Spinner } from '../../../components/ui';
import { formatDateTime, formatRelative } from '../../../lib/format';
import type { ActivityEvent, GroupDetail, Pagination } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';

// eslint-disable-next-line react-refresh/only-export-components
export function describe(e: ActivityEvent, groupId: string, currentUserId: string): ReactNode {
  const who = e.actor ? (e.actor.id === currentUserId ? 'You' : e.actor.name) : 'SplitKharcha';
  const target = e.target ? (e.target.id === currentUserId ? 'you' : e.target.name) : 'someone';
  const expense = e.expense ? (
    <>
      <Link to={`/app/groups/${groupId}/expenses/${e.expense.id}`}>{e.expense.description}</Link> (<Money paise={e.expense.amountPaise} />)
    </>
  ) : (
    <span className="muted">a deleted expense</span>
  );
  const settlement = e.settlement ? (
    <>
      {e.settlement.fromName} → {e.settlement.toName} (<Money paise={e.settlement.amountPaise} />)
    </>
  ) : (
    <span className="muted">a deleted payment</span>
  );

  switch (e.action) {
    case 'GROUP_CREATED':
      return <>{who} created the group</>;
    case 'GROUP_UPDATED':
      return <>{who} updated the group details</>;
    case 'GROUP_ARCHIVED':
      return <>{who} archived the group</>;
    case 'GROUP_RESTORED':
      return <>{who} restored the group</>;
    case 'MEMBER_ADDED':
      return <>{who} added {target}</>;
    case 'MEMBER_REMOVED':
      return e.self ? <>{who} left the group</> : <>{who} removed {target}</>;
    case 'MEMBER_ROLE_CHANGED':
      return (
        <>
          {who} made {target} {e.role === 'OWNER' ? 'an owner' : 'a member'}
        </>
      );
    case 'INVITATION_ACCEPTED':
      return <>{who} joined with an invite link</>;
    case 'EXPENSE_CREATED':
      return <>{who} added {expense}</>;
    case 'EXPENSE_UPDATED':
      return <>{who} edited {expense}</>;
    case 'EXPENSE_DELETED':
      return <>{who} deleted an expense</>;
    case 'RECURRING_EXPENSE_GENERATED':
      return <>Repeating expense added: {expense}</>;
    case 'SETTLEMENT_RECORDED':
      return <>{who} recorded a payment: {settlement}</>;
    case 'SETTLEMENT_DELETED':
      return <>{who} deleted a payment</>;
    case 'SETTLEMENT_CONFIRMED':
      return <>{who} confirmed receiving {settlement}</>;
    case 'SETTLEMENT_REJECTED':
      return <>{who} said this payment didn’t arrive: {settlement}</>;
    case 'ATTACHMENT_ADDED':
      return <>{who} attached a receipt to {expense}</>;
    case 'ATTACHMENT_REMOVED':
      return <>{who} removed a receipt from {expense}</>;
    case 'COMMENT_ADDED':
      return <>{who} commented on {expense}</>;
    case 'RECURRING_CREATED':
      return <>{who} set up a repeating expense</>;
    case 'RECURRING_UPDATED':
      return <>{who} changed a repeating expense</>;
    case 'RECURRING_PAUSED':
      return <>{e.actor ? `${who} paused` : 'SplitKharcha paused'} a repeating expense</>;
    case 'RECURRING_DELETED':
      return <>{who} stopped a repeating expense</>;
    case 'REMINDER_SENT':
      return <>{who} sent a payment reminder to {target}</>;
    case 'GROUP_EXPORTED':
      return <>{who} exported the group data</>;
    default:
      return <>{who}: {e.action.toLowerCase().replace(/_/g, ' ')}</>;
  }
}

export function ActivityTab({ group, currentUserId, refreshKey }: { group: GroupDetail; currentUserId: string; refreshKey: number }) {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<{ events: ActivityEvent[]; pagination: Pagination }>(
    `/groups/${group.id}/activity?page=${page}&r=${refreshKey}`,
  );
  if (loading && !data) return <Spinner label="Loading activity…" />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;
  if (data.events.length === 0) return <EmptyState title="No activity yet" />;

  return (
    <>
      <ol className="timeline">
        {data.events.map((e) => (
          <li key={e.id} className="timeline__item">
            <span className="timeline__dot" aria-hidden="true" />
            <div>
              <p className="text-sm">{describe(e, group.id, currentUserId)}</p>
              <p className="caption">
                <time dateTime={e.createdAt} title={formatDateTime(e.createdAt)}>
                  {formatRelative(e.createdAt)}
                </time>
              </p>
            </div>
          </li>
        ))}
      </ol>
      <PaginationControls page={data.pagination.page} totalPages={data.pagination.totalPages} onChange={setPage} />
    </>
  );
}
