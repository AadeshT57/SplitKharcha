import { ChevronLeft, ChevronRight, LayoutDashboard } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { BarChart } from '../../components/BarChart';
import { Card, EmptyState, ErrorState, MenuMark, Money, SectionTitle, Skeleton, StatCard } from '../../components/ui';
import { categoryColor } from '../../lib/categories';
import { CurrencyContext } from '../../lib/currency';
import { amountToInput, formatMoney, formatMonth, formatRelative, parseAmount, titleCase } from '../../lib/format';
import { categoryBudgets, groupHue, setCategoryBudget, type CategoryBudgets } from '../../lib/localPrefs';
import { api } from '../../lib/api';
import { toast } from '../../lib/toast';
import type { CustomerDashboard } from '../../lib/types';
import { upiPayLink } from '../../lib/upi';
import { useApi } from '../../lib/useApi';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function timeGreeting(now: Date) {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

function DashboardHello({ name }: { name: string }) {
  const now = new Date();
  const date = `${WEEKDAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]}`;
  const iso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return (
    <header className="dash-hello">
      <MenuMark icon={LayoutDashboard} />
      <div>
        <time className="dash-hello__date" dateTime={iso}>
          {date}
        </time>
        <h1 className="page-title">
          {timeGreeting(now)}, {name}
        </h1>
      </div>
    </header>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<CustomerDashboard>('/dashboard');
  const currency = data?.currency ?? 'INR';
  const money = (minor: number) => formatMoney(minor, { currency });
  const multiCurrency = (data?.otherCurrencies.length ?? 0) > 0;

  return (
    <CurrencyContext.Provider value={currency}>
      <DashboardHello name={user?.name.split(' ')[0] ?? 'there'} />
      {loading && !data && <Skeleton rows={5} label="Loading your dashboard" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && (
        <div className="stack-lg">
          {data.youOwe.length > 0 && <PaymentStack items={data.youOwe} />}
          {data.awaitingYou.length > 0 && (
            <Card className="card--compact">
              <SectionTitle subtitle="Payments to confirm.">Waiting on you</SectionTitle>
              <ul className="list">
                {data.awaitingYou.map((item) => (
                  <li key={item.id}>
                    <Link to={`/app/groups/${item.groupId}?tab=settlements`} className="list-item list-item--nowrap">
                      <span className="min-w-0">
                        <span className="item-title">Confirm {item.fromName}</span>
                        <span className="caption">{item.groupName}</span>
                      </span>
                      <Money paise={item.amountPaise} currency={item.currency} />
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <div className="grid-3">
            <StatCard label={multiCurrency ? `You are owed (${currency})` : 'You are owed'} value={<Money paise={data.totals.youAreOwedPaise} tone="positive" />} />
            <StatCard label={multiCurrency ? `You owe (${currency})` : 'You owe'} value={<Money paise={data.totals.youOwePaise} tone="negative" />} />
            <StatCard
              label="Net balance"
              value={<Money paise={data.totals.netPaise} signed />}
              hint={`Across ${data.totals.groupCount} group${data.totals.groupCount === 1 ? '' : 's'}`}
            />
          </div>
          {multiCurrency && (
            <Card className="card--compact">
              <p className="text-sm">
                <strong>Other currencies</strong> (never added together):{' '}
                {data.otherCurrencies.map((c, i) => (
                  <span key={c.currency}>
                    {i > 0 && ' · '}
                    {c.currency} <Money paise={c.netPaise} signed currency={c.currency} />
                  </span>
                ))}
              </p>
            </Card>
          )}

          {data.groups.length === 0 ? (
            <EmptyState
              title="No groups yet"
              description="Create a group for a trip, your flat or a night out, then add expenses as they happen."
              action={
                <Link to="/app/groups" className="btn btn--primary">
                  Create your first group
                </Link>
              }
            />
          ) : (
            <div className="columns">
              <Card>
                <SectionTitle subtitle={`Your share of expenses compared with what you paid upfront${multiCurrency ? ` (${currency} groups)` : ''}.`}>
                  Monthly spending
                </SectionTitle>
                <BarChart
                  title="Monthly spending for the last six months"
                  labels={data.monthlySpending.map((m) => formatMonth(m.month))}
                  series={[
                    { label: 'Your share', color: 'var(--chart-1)', values: data.monthlySpending.map((m) => m.yourSharePaise) },
                    { label: 'You paid', color: 'var(--chart-2)', values: data.monthlySpending.map((m) => m.youPaidPaise) },
                  ]}
                  formatValue={money}
                />
              </Card>
              <Card>
                <SectionTitle>Balances by group</SectionTitle>
                <ul className="list">
                  {data.groups.map((g) => (
                    <li key={g.id}>
                      <Link to={`/app/groups/${g.id}`} className="list-item list-item--nowrap">
                        <span className="row min-w-0">
                          <span className="group-mark" style={{ background: groupHue(g.name) }} aria-hidden="true">
                            {g.name.trim().charAt(0).toUpperCase()}
                          </span>
                          <span className="strong break-words">
                            {g.name} {g.archived && <span className="text-xs muted">(archived)</span>}
                          </span>
                        </span>
                        <span className="text-right text-sm">
                          <Money paise={g.netPaise} signed currency={g.currency} />
                          <span className="caption">{g.netPaise > 0 ? 'you are owed' : g.netPaise < 0 ? 'you owe' : 'settled'}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          )}

          {data.recentExpenses.length > 0 && (
            <div className="columns">
              <Card>
                <SectionTitle>Recent expenses</SectionTitle>
                <ul className="list">
                  {data.recentExpenses.map((e) => (
                    <li key={e.id}>
                      <Link to={`/app/groups/${e.groupId}/expenses/${e.id}`} className="list-item list-item--nowrap">
                        <span className="min-w-0">
                          <span className="item-title break-words">{e.description}</span>
                          <span className="caption">
                            {e.groupName} · {e.paidBy.name} paid · <time dateTime={e.expenseDate}>{formatRelative(e.expenseDate)}</time>
                          </span>
                        </span>
                        <span className="text-right text-sm">
                          <Money paise={e.amountPaise} currency={e.currency} />
                          <span className="caption">your share {formatMoney(e.yourSharePaise, { currency: e.currency })}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
              <Card>
                <SectionTitle>Where your money went</SectionTitle>
                {data.categoryBreakdown.length === 0 ? (
                  <p className="text-sm muted">No spending in the last six months.</p>
                ) : (
                  <CategoryBars items={data.categoryBreakdown} month={data.categoryThisMonth} currency={currency} format={money} />
                )}
              </Card>
            </div>
          )}
        </div>
      )}
    </CurrencyContext.Provider>
  );
}

function PaymentStack({ items }: { items: CustomerDashboard['youOwe'] }) {
  const [index, setIndex] = useState(0);
  const front = index % items.length;
  const depth = Math.min(items.length - 1, 3);
  return (
    <div className="pay-stack">
      <div className="pay-stack__pile" style={{ paddingBottom: depth * 10 }}>
        {Array.from({ length: depth }, (_, step) => (
          <div
            key={step}
            className="pay-stack__layer"
            style={{ top: (step + 1) * 10, left: (step + 1) * 8, right: Math.max(0, 24 - (step + 1) * 8), zIndex: depth - step }}
            aria-hidden="true"
          />
        ))}
        <div className="pay-stack__front">
          {items.length > 1 && (
            <>
              <button type="button" className="pay-stack__nav pay-stack__nav--prev" aria-label="Previous payment" onClick={() => setIndex((n) => (n - 1 + items.length) % items.length)}>
                <ChevronLeft size={18} aria-hidden="true" />
              </button>
              <button type="button" className="pay-stack__nav pay-stack__nav--next" aria-label="Next payment" onClick={() => setIndex((n) => (n + 1) % items.length)}>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </>
          )}
          <NextPayment key={`${items[front]!.groupId}-${items[front]!.toUserId}`} item={items[front]!} />
        </div>
      </div>
      {items.length > 1 && (
        <p className="pay-stack__count">
          {front + 1} of {items.length}
        </p>
      )}
    </div>
  );
}

function NextPayment({ item }: { item: CustomerDashboard['youOwe'][number] }) {
  const message = `Hi ${item.toName.split(' ')[0]}, ${formatMoney(item.amountPaise, { currency: item.currency })} for ${item.groupName}${item.toUpiId ? `. UPI: ${item.toUpiId}` : ''}.`;
  return (
    <Card className="card--compact pay-next">
      <div className="pay-next__main">
        <p className="caption">Next payment</p>
        <p className="section-title">
          You owe {item.toName} <Money paise={item.amountPaise} currency={item.currency} />
        </p>
        <p className="text-sm muted">
          {item.groupName}
          {item.openSince ? ` · open since ${item.openSince}` : ''}
          {item.dueOn ? ` · due ${item.dueOn}` : ''}
        </p>
      </div>
      <div className="pay-next__side">
        <div className="pay-next__when">
          <label htmlFor={`pay-on-${item.groupId}-${item.toUserId}`}>I’ll pay on</label>
          <input
            id={`pay-on-${item.groupId}-${item.toUserId}`}
            type="date"
            className="control"
            defaultValue={item.dueOn ?? ''}
            onChange={(e) => {
              if (!e.target.value) return;
              void api(`/groups/${item.groupId}/promises`, { method: 'PUT', body: { toUserId: item.toUserId, dueOn: e.target.value } }).then(
                () => toast.success('Date saved.'),
                () => toast.error('Could not save that date.'),
              );
            }}
          />
        </div>
        <div className="pay-next__actions">
          <Link to={`/app/groups/${item.groupId}?tab=balances`} className="btn btn--primary">
            Record payment
          </Link>
          {item.toUpiId && (
            <a className="btn btn--secondary" href={upiPayLink({ payeeVpa: item.toUpiId, payeeName: item.toName, amountPaise: item.amountPaise, note: `SplitKharcha: ${item.groupName}` })}>
              Pay via UPI
            </a>
          )}
          <button
            type="button"
            className="btn btn--ghost"
            onClick={() => {
              void navigator.clipboard.writeText(message).then(
                () => toast.success('Message copied.'),
                () => toast.info(message),
              );
            }}
          >
            Copy message
          </button>
        </div>
      </div>
    </Card>
  );
}

function CategoryBars({
  items,
  month,
  currency,
  format,
}: {
  items: CustomerDashboard['categoryBreakdown'];
  month: CustomerDashboard['categoryThisMonth'];
  currency: string;
  format: (minor: number) => string;
}) {
  const [budgets, setBudgets] = useState<CategoryBudgets>(() => categoryBudgets());
  const total = items.reduce((a, i) => a + i.yourSharePaise, 0) || 1;
  const thisMonth = new Map(month.map((item) => [item.category, item.yourSharePaise]));
  return (
    <ul className="stack-sm">
      {items.map((item) => {
        const pct = Math.round((item.yourSharePaise / total) * 100);
        const spent = thisMonth.get(item.category) ?? 0;
        const limit = budgets[item.category];
        return (
          <li key={item.category}>
            <div className="row-between nowrap text-sm">
              <span>{titleCase(item.category)}</span>
              <span className="num">
                {format(item.yourSharePaise)} <span className="muted">({pct}%)</span>
              </span>
            </div>
            <div className="bar" aria-hidden="true">
              <div className="bar__fill" style={{ width: `${pct}%`, background: categoryColor(item.category) }} />
            </div>
            <label className="row text-xs muted">
              <span>This month {format(spent)}{limit ? ` of ${format(limit)}` : ''}</span>
              <input
                className="control control--amount"
                inputMode="decimal"
                aria-label={`Monthly limit for ${titleCase(item.category)}`}
                placeholder="Monthly limit"
                defaultValue={limit ? amountToInput(limit, currency) : ''}
                onBlur={(e) => {
                  const parsed = e.target.value.trim() ? parseAmount(e.target.value, currency) : null;
                  setBudgets(setCategoryBudget(item.category, parsed));
                }}
              />
            </label>
          </li>
        );
      })}
    </ul>
  );
}
