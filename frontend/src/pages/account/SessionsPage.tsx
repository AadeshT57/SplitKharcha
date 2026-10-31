import { useState } from 'react';
import { TwoStepCard } from '../../components/TwoStepCard';
import { Alert, Badge, Button, Card, ErrorState, PageHeader, Spinner } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { describeUserAgent, formatDateTime } from '../../lib/format';
import type { SessionInfo } from '../../lib/types';
import { useApi } from '../../lib/useApi';

export function SessionsPage() {
  const { data, error, loading, reload } = useApi<{ sessions: SessionInfo[] }>('/account/sessions');
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function revoke(id: string) {
    setBusyId(id);
    setMessage(null);
    try {
      await api(`/account/sessions/${id}`, { method: 'DELETE' });
      setMessage({ tone: 'success', text: 'Session signed out.' });
      reload();
    } catch (err) {
      setMessage({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  async function revokeOthers() {
    setBusyId('others');
    setMessage(null);
    try {
      const res = await api<{ revoked: number }>('/account/sessions/revoke-others', { method: 'POST' });
      setMessage({ tone: 'success', text: `Signed out ${res.revoked} other session${res.revoked === 1 ? '' : 's'}.` });
      reload();
    } catch (err) {
      setMessage({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  }

  const others = data?.sessions.filter((s) => !s.current).length ?? 0;

  return (
    <>
      <PageHeader
        title="Sessions & security"
        description="Turn on two-step verification and review the devices signed in to your account. Sign out anything you don’t recognise."
        actions={
          others > 0 ? (
            <Button variant="secondary" loading={busyId === 'others'} onClick={() => void revokeOthers()}>
              Sign out all other sessions
            </Button>
          ) : undefined
        }
      />
      <div className="stack">
        <TwoStepCard />
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        {loading && !data && <Spinner label="Loading sessions…" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data && (
          <Card>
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
          </Card>
        )}
      </div>
    </>
  );
}
