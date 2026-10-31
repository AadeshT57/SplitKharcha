import { CheckCheck, CircleAlert, List } from 'lucide-react';
import { useState } from 'react';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Modal, PageHeader, PaginationControls, Spinner, Tabs, TextField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, titleCase } from '../../lib/format';
import type { Pagination, SecurityAlert } from '../../lib/types';
import { useApi } from '../../lib/useApi';

type Status = 'open' | 'acknowledged' | 'all';
const severityTone = { HIGH: 'negative', MEDIUM: 'warning', LOW: 'neutral' } as const;

export function AlertsPage() {
  const [status, setStatus] = useState<Status>('open');
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<{ alerts: SecurityAlert[]; openCount: number; pagination: Pagination }>(
    `/admin/alerts?status=${status}&page=${page}`,
  );
  const [ack, setAck] = useState<SecurityAlert | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [scanMsg, setScanMsg] = useState<string | null>(null);

  async function scan() {
    setBusy(true);
    setScanMsg(null);
    try {
      const res = await api<{ raised: number; updated: number }>('/admin/alerts/scan', { method: 'POST' });
      setScanMsg(res.raised > 0 ? `${res.raised} new alert${res.raised === 1 ? '' : 's'} raised.` : 'No new suspicious activity found.');
      reload();
    } catch (err) {
      setScanMsg(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Security alerts"
        description="Raised automatically from the audit log: repeated failed logins, administrator MFA failures, bursts of password resets and mass suspensions."
        actions={
          <Button variant="secondary" loading={busy && !ack} onClick={() => void scan()}>
            Check now
          </Button>
        }
      />
      {scanMsg && <Alert tone="info">{scanMsg}</Alert>}
      <Tabs
        tabs={[
          { id: 'open', label: data ? `Open (${data.openCount})` : 'Open', icon: CircleAlert },
          { id: 'acknowledged', label: 'Acknowledged', icon: CheckCheck },
          { id: 'all', label: 'All', icon: List },
        ]}
        active={status}
        onChange={(s) => {
          setStatus(s);
          setPage(1);
        }}
      />
      {loading && !data && <Spinner label="Loading alerts…" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && data.alerts.length === 0 && <EmptyState title={status === 'open' ? 'No open alerts' : 'No alerts'} description="Checks run every 5 minutes." />}
      {data && data.alerts.length > 0 && (
        <div className="stack">
          {data.alerts.map((a) => (
            <Card key={a.id} className="card--compact">
              <div className="row-between">
                <div className="min-w-0">
                  <div className="row">
                    <Badge tone={severityTone[a.severity]}>{titleCase(a.severity)}</Badge>
                    <span className="text-xs muted">{titleCase(a.rule)}</span>
                  </div>
                  <p className="strong">{a.summary}</p>
                  <p className="caption">
                    First seen {formatDateTime(a.firstSeenAt)} · last seen {formatDateTime(a.lastSeenAt)}
                    {a.acknowledgedAt && ` · acknowledged by ${a.acknowledgedBy?.name ?? 'an administrator'} on ${formatDateTime(a.acknowledgedAt)}`}
                  </p>
                </div>
                {!a.acknowledgedAt && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setAck(a);
                      setNote('');
                      setActionError(null);
                    }}
                  >
                    Acknowledge
                  </Button>
                )}
              </div>
            </Card>
          ))}
          <PaginationControls page={data.pagination.page} totalPages={data.pagination.totalPages} onChange={setPage} />
        </div>
      )}

      <Modal open={ack !== null} onClose={() => setAck(null)} title="Acknowledge alert">
        <form
          className="stack"
          noValidate
          onSubmit={async (e) => {
            e.preventDefault();
            if (!ack) return;
            setBusy(true);
            try {
              await api(`/admin/alerts/${ack.id}/acknowledge`, { method: 'POST', body: note.trim() ? { note: note.trim() } : {} });
              setAck(null);
              reload();
            } catch (err) {
              setActionError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <p className="text-sm">{ack?.summary}</p>
          {actionError && <Alert>{actionError}</Alert>}
          <TextField label="What did you find? (optional, recorded in the audit log)" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="actions">
            <Button variant="secondary" onClick={() => setAck(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={busy}>
              Acknowledge
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
