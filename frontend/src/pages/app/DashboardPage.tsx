import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { BarChart } from '../../components/BarChart';
import { Card, EmptyState, ErrorState, Money, PageHeader, SectionTitle, Spinner, StatCard } from '../../components/ui';
import { categoryColor } from '../../lib/categories';
import { CurrencyContext } from '../../lib/currency';
import { formatDate, formatMoney, formatMonth, titleCase } from '../../lib/format';
import type { CustomerDashboard } from '../../lib/types';
import { useApi } from '../../lib/useApi';

export function DashboardPage() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useApi<CustomerDashboard>('/dashboard');
  const currency = data?.currency ?? 'INR';
  const money = (minor: number) => formatMoney(minor, { currency });
  const multiCurrency = (data?.otherCurrencies.length ?? 0) > 0;

  return (
    <CurrencyContext.Provider value={currency}>
      <PageHeader title={`Hi, ${user?.name.split(' ')[0] ?? 'there'}`} description="Here’s where you stand across all your groups." />
      {loading && !data && <Spinner label="Loading your dashboard…" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && (
        <div className="stack-lg">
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
                        <span className="strong break-words">
                          {g.name} {g.archived && <span className="text-xs muted">(archived)</span>}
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
                            {e.groupName} · {e.paidBy.name} paid · {formatDate(e.expenseDate)}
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
                  <CategoryBars items={data.categoryBreakdown} format={money} />
                )}
              </Card>
            </div>
          )}
        </div>
      )}
    </CurrencyContext.Provider>
  );
}

function CategoryBars({ items, format }: { items: CustomerDashboard['categoryBreakdown']; format: (minor: number) => string }) {
  const total = items.reduce((a, i) => a + i.yourSharePaise, 0) || 1;
  return (
    <ul className="stack-sm">
      {items.map((item) => {
        const pct = Math.round((item.yourSharePaise / total) * 100);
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
          </li>
        );
      })}
    </ul>
  );
}
