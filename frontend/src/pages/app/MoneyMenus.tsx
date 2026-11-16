import { Activity, CalendarClock, Receipt } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { CurrencyContext } from '../../lib/currency';
import { formatDate, formatRelative } from '../../lib/format';
import { Card, EmptyState, ErrorState, Money, PageHeader, Skeleton } from '../../components/ui';
import { useApi } from '../../lib/useApi';
import type { ActivityEvent } from '../../lib/types';
import { describe } from './group/ActivityTab';

type DraftBill = {
  id: string;
  description: string;
  expenseDate: string;
  people: number;
  groupId: string;
  groupName: string;
  currency: string;
};

type Share = {
  expenseId: string | null;
  description: string | null;
  expenseDate: string | null;
  amountPaise: number;
  direction: 'you_owe' | 'owes_you';
  groupId: string;
  groupName: string;
  currency: string;
  personName: string;
};

export function BillsPage() {
  const { data, error, loading, reload } = useApi<{ drafts: DraftBill[]; shares: Share[] }>('/inbox/bills');

  return (
    <>
      <PageHeader icon={Receipt} title="Bills" description="Open checks at the table, and the shares that are still unpaid." />
      {loading && !data && <Skeleton rows={4} label="Loading bills" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && data.drafts.length === 0 && data.shares.length === 0 && (
        <EmptyState title="No open bills" description="Start one from a group with Open a bill, or it will show here once someone still owes a share." />
      )}
      {data && data.drafts.length > 0 && (
        <Card className="card--compact stack-sm section-head">
          <h2 className="section-title">At the table</h2>
          <ul className="list">
            {data.drafts.map((bill) => (
              <li key={bill.id}>
                <Link to={`/app/groups/${bill.groupId}/expenses/${bill.id}`} className="list-item list-item--nowrap">
                  <span>
                    <span className="item-title">{bill.description}</span>
                    <span className="caption">
                      {bill.groupName} · {bill.people} {bill.people === 1 ? 'person' : 'people'}
                    </span>
                  </span>
                  <span className="caption">{formatDate(bill.expenseDate)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {data && data.shares.length > 0 && (
        <Card className="card--compact stack-sm section-head">
          <h2 className="section-title">Still unpaid</h2>
          <ul className="list">
            {data.shares.map((share) => (
              <li key={`${share.groupId}-${share.expenseId}-${share.personName}`}>
                <Link to={`/app/groups/${share.groupId}/expenses/${share.expenseId}`} className="list-item list-item--nowrap">
                  <span>
                    <span className="item-title">{share.description}</span>
                    <span className="caption">
                      {share.groupName} · {share.direction === 'you_owe' ? `You owe ${share.personName}` : `${share.personName} owes you`}
                      {share.expenseDate ? ` · ${formatDate(share.expenseDate)}` : ''}
                    </span>
                  </span>
                  <Money paise={share.amountPaise} currency={share.currency} />
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

type FeedEvent = ActivityEvent & { groupId: string | null; groupName: string; currency: string };

export function ActivityPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<{ events: FeedEvent[] }>('/inbox/activity');

  return (
    <>
      <PageHeader icon={Activity} title="Activity" description="What changed across every group you’re in." />
      {loading && !data && <Skeleton rows={5} label="Loading activity" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && data.events.length === 0 && <EmptyState title="Nothing has happened yet" description="Expenses and payments show up here." />}
      {data && data.events.length > 0 && user && (
        <ol className="timeline">
          {data.events.map((event) => (
            <li key={event.id} className="timeline__item">
              <span className="timeline__dot" aria-hidden="true" />
              <CurrencyContext.Provider value={event.currency}>
                <div>
                  <p className="text-sm">{describe(event, event.groupId ?? '', user.id)}</p>
                  <p className="caption">
                    {event.groupId ? <Link to={`/app/groups/${event.groupId}`}>{event.groupName}</Link> : event.groupName}
                    {' · '}
                    <time dateTime={event.createdAt}>{formatRelative(event.createdAt)}</time>
                  </p>
                </div>
              </CurrencyContext.Provider>
            </li>
          ))}
        </ol>
      )}
    </>
  );
}

type DueItem = {
  id: string;
  dueOn: string;
  direction: 'you_pay' | 'they_pay';
  groupId: string;
  groupName: string;
  currency: string;
  personName: string;
};

export function DuePage() {
  const { data, error, loading, reload } = useApi<{ promises: DueItem[] }>('/inbox/due');

  return (
    <>
      <PageHeader icon={CalendarClock} title="Due" description="Dates someone has put on a payment." />
      {loading && !data && <Skeleton rows={4} label="Loading due dates" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && data.promises.length === 0 && (
        <EmptyState title="No dates yet" description="On the dashboard, “I’ll pay on” keeps a date next to a payment. It shows up here." />
      )}
      {data && data.promises.length > 0 && (
        <ul className="stack">
          {data.promises.map((item) => (
            <li key={item.id}>
              <Link to={`/app/groups/${item.groupId}?tab=balances`} className="list-item list-item--nowrap card card--compact">
                <span>
                  <span className="item-title">{item.direction === 'you_pay' ? `You pay ${item.personName}` : `${item.personName} pays you`}</span>
                  <span className="caption">{item.groupName}</span>
                </span>
                <span className="text-sm">{formatDate(item.dueOn)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
