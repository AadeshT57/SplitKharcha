import { MonitorSmartphone } from 'lucide-react';
import { useState } from 'react';
import { TwoStepCard } from '../../components/TwoStepCard';
import { Badge, Button, Card, ErrorState, PageHeader, Spinner } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { toast } from '../../lib/toast';
import { describeUserAgent, formatDateTime } from '../../lib/format';
import type { SessionInfo } from '../../lib/types';
import { useApi } from '../../lib/useApi';

export function SessionsPage({ embedded = false }: { embedded?: boolean }) {
  const { data, error, loading, reload } = useApi<{ sessions: SessionInfo[] }>('/account/sessions');
  const [busyId, setBusyId] = useState<string | null>(null);

  async function revoke(id: string) {
    setBusyId(id);
    try {
      await api(`/account/sessions/${id}`, { method: 'DELETE' });
      toast.success('Session signed out.');
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function revokeOthers() {
    setBusyId('others');
    try {
      const res = await api<{ revoked: number }>('/account/sessions/revoke-others', { method: 'POST' });
      toast.success(`Signed out ${res.revoked} other session${res.revoked === 1 ? '' : 's'}.`);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  const others = data?.sessions.filter((s) => !s.current).length ?? 0;

  const sessions = (
    <Card className="stack">
      <div className="row-between">
        <div className="section-head">
          <h2 className="section-title account-card__title">
            <span className="account-card__icon" aria-hidden="true">
              <MonitorSmartphone size={16} />
            </span>
            Active sessions
          </h2>
          <p className="section-subtitle">Devices signed in to your account. Sign out any you don’t recognise.</p>
        </div>
        {others > 0 && (
          <Button variant="secondary" loading={busyId === 'others'} onClick={() => void revokeOthers()}>
            Sign out other sessions
          </Button>
        )}
      </div>
      {loading && !data && <Spinner label="Loading sessions…" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && (
        <ul className="list">
          {data.sessions.map((s) => (
            <li key={s.id} className="list-item">
              <span className="text-sm">
                <span className="row strong">
                  {describeUserAgent(s.userAgent)} {s.current && <Badge tone="positive">This device</Badge>}
                </span>
                <span className="caption">
                  {s.ipAddress ?? 'Unknown IP'} · signed in {formatDateTime(s.createdAt)} · last active {formatDateTime(s.lastActiveAt)}
                </span>
              </span>
              {!s.current && (
                <Button variant="ghost" loading={busyId === s.id} onClick={() => void revoke(s.id)}>
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );

  if (embedded) return sessions;

  return (
    <>
      <PageHeader
        title="Sessions & security"
        description="Turn on two-step verification and review the devices signed in to your account."
      />
      <div className="stack">
        <TwoStepCard />
        {sessions}
      </div>
    </>
  );
}
