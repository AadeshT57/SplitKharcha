import { Link } from 'react-router-dom';
import { Alert, Badge, Card, ErrorState, PageHeader, SectionTitle, Spinner, StatCard } from '../../components/ui';
import { formatDateTime, titleCase } from '../../lib/format';
import type { AdminUser } from '../../lib/types';
import { useApi } from '../../lib/useApi';
import { statusTone } from './adminUtils';

type DashboardResponse = {
  stats: {
    customers: { total: number; active: number; pendingVerification: number; suspended: number; newLast30Days: number };
    groups: { total: number; active: number };
    expenses: { total: number; last30Days: number };
    settlements: { total: number };
    security: { activeSessions: number; failedLoginsLast24h: number; openAlerts: number };
  };
  recentUsers: AdminUser[];
};

type HealthResponse = {
  status: 'ok' | 'degraded';
  database: 'up' | 'down';
  databaseLatencyMs: number;
  uptimeSeconds: number;
  memoryMb: { rss: number; heapUsed: number };
  nodeVersion: string;
};

function formatUptime(seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function AdminDashboardPage() {
  const { data, error, loading, reload } = useApi<DashboardResponse>('/admin/dashboard');
  const health = useApi<HealthResponse>('/admin/health');

  return (
    <>
      <PageHeader title="Platform overview" description="Aggregate counts only. Customers’ private financial details are not shown here." />
      {loading && !data && <Spinner label="Loading statistics…" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && (
        <div className="stack-lg">
          {data.stats.security.openAlerts > 0 && (
            <Alert tone="warning">
              <div className="row-between">
                <span>
                  <strong>{data.stats.security.openAlerts}</strong> open security alert{data.stats.security.openAlerts === 1 ? '' : 's'} need review.
                </span>
                <Link to="/admin/alerts" className="link--inherit strong">
                  Review alerts →
                </Link>
              </div>
            </Alert>
          )}
          <div className="grid-4">
            <StatCard label="Customers" value={data.stats.customers.total} hint={`${data.stats.customers.newLast30Days} new in 30 days`} />
            <StatCard label="Active groups" value={data.stats.groups.active} hint={`${data.stats.groups.total} total`} />
            <StatCard label="Expenses" value={data.stats.expenses.total} hint={`${data.stats.expenses.last30Days} in 30 days`} />
            <StatCard label="Repayments" value={data.stats.settlements.total} />
          </div>

          <div className="grid-3">
            <Card>
              <SectionTitle>Accounts</SectionTitle>
              <dl className="summary">
                <Row label="Active" value={data.stats.customers.active} />
                <Row label="Pending verification" value={data.stats.customers.pendingVerification} />
                <Row label="Suspended" value={data.stats.customers.suspended} />
              </dl>
            </Card>
            <Card>
              <SectionTitle>Security</SectionTitle>
              <dl className="summary">
                <Row label="Active sessions" value={data.stats.security.activeSessions} />
                <Row label="Failed logins (24h)" value={data.stats.security.failedLoginsLast24h} />
                <Row label="Open security alerts" value={data.stats.security.openAlerts} />
              </dl>
              <p className="divider-top text-sm">
                <Link to="/admin/audit-logs" className="link">
                  View audit logs →
                </Link>
              </p>
            </Card>
            <Card>
              <SectionTitle>System health</SectionTitle>
              {health.error && <p className="text-sm text-negative">Health check failed: {health.error.message}</p>}
              {health.data && (
                <dl className="summary">
                  <div>
                    <dt>Status</dt>
                    <dd>
                      <Badge tone={health.data.status === 'ok' ? 'positive' : 'negative'}>{health.data.status === 'ok' ? 'Healthy' : 'Degraded'}</Badge>
                    </dd>
                  </div>
                  <Row label="Database" value={`${health.data.database} · ${health.data.databaseLatencyMs} ms`} />
                  <Row label="Uptime" value={formatUptime(health.data.uptimeSeconds)} />
                  <Row label="Memory (heap / RSS)" value={`${health.data.memoryMb.heapUsed} / ${health.data.memoryMb.rss} MB`} />
                  <Row label="Node" value={health.data.nodeVersion} />
                </dl>
              )}
            </Card>
          </div>

          <Card>
            <SectionTitle>Newest customers</SectionTitle>
            {data.recentUsers.length === 0 ? (
              <p className="text-sm muted">No customers yet.</p>
            ) : (
              <ul className="list">
                {data.recentUsers.map((u) => (
                  <li key={u.id}>
                    <Link to={`/admin/users/${u.id}`} className="list-item list-item--tight">
                      <span className="min-w-0 text-sm">
                        <span className="item-title">{u.name}</span>
                        <span className="caption break-words">{u.email}</span>
                      </span>
                      <span className="row text-xs muted">
                        <Badge tone={statusTone(u.status)}>{titleCase(u.status)}</Badge>
                        {formatDateTime(u.createdAt)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function Row({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
