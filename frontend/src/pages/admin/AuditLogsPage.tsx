import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, EmptyState, ErrorState, Field, Input, PageHeader, PaginationControls, Select, Spinner } from '../../components/ui';
import { toQuery } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import type { AuditLogEntry, Pagination } from '../../lib/types';
import { useApi } from '../../lib/useApi';

function PersonLink({ person }: { person: AuditLogEntry['actor'] }) {
  if (!person) return <span className="muted">—</span>;
  return (
    <Link to={`/admin/users/${person.id}`} className="link">
      {person.name}
    </Link>
  );
}

function summarize(metadata: AuditLogEntry['metadata']): string {
  if (!metadata) return '';
  return Object.entries(metadata)
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`)
    .join(' · ');
}

export function AuditLogsPage() {
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [actions, setActions] = useState<string[]>([]);

  const { data, error, loading, reload } = useApi<{ logs: AuditLogEntry[]; actions: string[]; pagination: Pagination }>(
    `/admin/audit-logs${toQuery({ action, from, to, page, pageSize: 50 })}`,
  );
  if (data && actions.length === 0 && data.actions.length > 0) setActions(data.actions);

  return (
    <>
      <PageHeader title="Audit logs" description="Security-relevant and administrative events. Logs never contain passwords or tokens." />
      <div className="stack">
        <div className="grid-4">
          <Field label="Action">
            {({ id }) => (
              <Select
                id={id}
                value={action}
                onChange={(e) => {
                  setAction(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All actions</option>
                {actions.map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="From">
            {({ id }) => (
              <Input
                id={id}
                type="date"
                value={from}
                onChange={(e) => {
                  setFrom(e.target.value);
                  setPage(1);
                }}
              />
            )}
          </Field>
          <Field label="To">
            {({ id }) => (
              <Input
                id={id}
                type="date"
                value={to}
                onChange={(e) => {
                  setTo(e.target.value);
                  setPage(1);
                }}
              />
            )}
          </Field>
          <div className="filter-panel__end">
            <Button
              variant="ghost"
              onClick={() => {
                setAction('');
                setFrom('');
                setTo('');
                setPage(1);
              }}
            >
              Clear
            </Button>
          </div>
        </div>

        {loading && !data && <Spinner label="Loading audit logs…" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data && data.logs.length === 0 && <EmptyState title="No events match these filters" />}
        {data && data.logs.length > 0 && (
          <div>
            <div className="table-wrap">
              <table className="table table--xwide table--stack">
                <caption className="sr-only">Audit log entries</caption>
                <thead>
                  <tr>
                    <th scope="col">Time</th>
                    <th scope="col">Action</th>
                    <th scope="col">Actor</th>
                    <th scope="col">Target</th>
                    <th scope="col">Details</th>
                    <th scope="col">IP</th>
                  </tr>
                </thead>
                <tbody>
                  {data.logs.map((log) => (
                    <tr key={log.id}>
                      <td className="nowrap">{formatDateTime(log.createdAt)}</td>
                      <td data-label="Action" className="mono">{log.action}</td>
                      <td data-label="Actor">
                        <PersonLink person={log.actor} />
                      </td>
                      <td data-label="Target">
                        <PersonLink person={log.target} />
                      </td>
                      <td data-label="Details" className="audit-details">
                        {log.entityType && (
                          <span className="block">
                            {log.entityType} {log.entityId}
                          </span>
                        )}
                        {summarize(log.metadata)}
                      </td>
                      <td data-label="IP" className="text-xs muted">{log.ipAddress ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationControls page={data.pagination.page} totalPages={data.pagination.totalPages} onChange={setPage} />
          </div>
        )}
      </div>
    </>
  );
}
