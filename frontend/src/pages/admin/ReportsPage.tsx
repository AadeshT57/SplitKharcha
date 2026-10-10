import { BarChart } from '../../components/BarChart';
import { Card, ErrorState, PageHeader, SectionTitle, Spinner, StatCard } from '../../components/ui';
import { formatMonth } from '../../lib/format';
import { useApi } from '../../lib/useApi';

type Reports = {
  months: string[];
  series: { signups: number[]; groups: number[]; expenses: number[]; settlements: number[] };
  activityLast7Days: Array<{ action: string; count: number }>;
};

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

export function ReportsPage() {
  const { data, error, loading, reload } = useApi<Reports>('/admin/reports');
  const labels = data?.months.map(formatMonth) ?? [];
  const count = (n: number) => n.toLocaleString('en-IN');

  return (
    <>
      <PageHeader title="Reports" description="Platform growth over the last 12 months. Counts only — no amounts or personal data." />
      {loading && !data && <Spinner label="Loading reports…" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && (
        <div className="stack-lg">
          <div className="grid-4">
            <StatCard label="Sign-ups (12 mo)" value={count(sum(data.series.signups))} />
            <StatCard label="Groups created" value={count(sum(data.series.groups))} />
            <StatCard label="Expenses added" value={count(sum(data.series.expenses))} />
            <StatCard label="Repayments recorded" value={count(sum(data.series.settlements))} />
          </div>
          <div className="columns columns--equal">
            <Card>
              <SectionTitle>Sign-ups and groups</SectionTitle>
              <BarChart
                title="Monthly sign-ups and groups created"
                labels={labels}
                formatValue={count}
                series={[
                  { label: 'Sign-ups', color: 'var(--chart-3)', values: data.series.signups },
                  { label: 'Groups', color: 'var(--chart-2)', values: data.series.groups },
                ]}
              />
            </Card>
            <Card>
              <SectionTitle>Activity</SectionTitle>
              <BarChart
                title="Monthly expenses and repayments"
                labels={labels}
                formatValue={count}
                series={[
                  { label: 'Expenses', color: 'var(--chart-1)', values: data.series.expenses },
                  { label: 'Repayments', color: 'var(--chart-4)', values: data.series.settlements },
                ]}
              />
            </Card>
          </div>
          <Card>
            <SectionTitle>Top events, last 7 days</SectionTitle>
            {data.activityLast7Days.length === 0 ? (
              <p className="text-sm muted">No events.</p>
            ) : (
              <dl className="summary">
                {data.activityLast7Days.map((a) => (
                  <div key={a.action}>
                    <dt className="mono">{a.action}</dt>
                    <dd>{count(a.count)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
