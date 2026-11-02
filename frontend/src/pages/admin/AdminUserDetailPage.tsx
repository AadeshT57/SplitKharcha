import { ArrowLeft, Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { usePageTitle } from '../../components/DocumentTitle';
import { Alert, Badge, Button, Card, ErrorState, Field, Modal, SectionTitle, Spinner, Textarea } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { formatDateTime, titleCase } from '../../lib/format';
import type { AdminUser } from '../../lib/types';
import { useApi } from '../../lib/useApi';
import { statusTone } from './adminUtils';

type UserDetail = AdminUser & { updatedAt: string; activeSessions: number };
type SecurityEvent = { id: string; action: string; createdAt: string; ipAddress: string | null; metadata: Record<string, unknown> | null; actor: { id: string; name: string } | null };

export function AdminUserDetailPage() {
  const { userId = '' } = useParams();
  const { user: me } = useAuth();
  const { data, error, loading, reload } = useApi<{ user: UserDetail; securityEvents: SecurityEvent[] }>(`/admin/users/${userId}`);
  const [statusModal, setStatusModal] = useState<'SUSPENDED' | 'ACTIVE' | null>(null);
  usePageTitle(data?.user.name ?? null);

  if (loading && !data) return <Spinner label="Loading user…" />;
  if (error?.status === 404) return <Alert>User not found.</Alert>;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;
  const { user, securityEvents } = data;
  const manageable = user.role === 'CUSTOMER' && user.id !== me?.id;

  return (
    <>
      <Link to="/admin/users" className="back-link">
        <ArrowLeft size={16} aria-hidden="true" />
        All users
      </Link>
      <div className="group-header">
        <div>
          <div className="row">
            <h1 className="page-title">{user.name}</h1>
            <Badge tone={statusTone(user.status)}>{titleCase(user.status)}</Badge>
            <Badge>{titleCase(user.role)}</Badge>
          </div>
          <p className="page-meta">{user.email}</p>
        </div>
        {manageable && (
          <div>
            {user.status === 'SUSPENDED' ? (
              <Button onClick={() => setStatusModal('ACTIVE')}>Reactivate account</Button>
            ) : (
              <Button variant="danger" onClick={() => setStatusModal('SUSPENDED')}>
                Suspend account
              </Button>
            )}
          </div>
        )}
      </div>

      <div className="stack-lg">
        <div className="columns columns--sidebar">
          <Card>
            <SectionTitle>Account</SectionTitle>
            <dl className="details">
              <dt>Joined</dt>
              <dd>{formatDateTime(user.createdAt)}</dd>
              <dt>Email verified</dt>
              <dd>{user.emailVerifiedAt ? formatDateTime(user.emailVerifiedAt) : 'No'}</dd>
              <dt>Last login</dt>
              <dd>{user.lastLoginAt ? formatDateTime(user.lastLoginAt) : 'Never'}</dd>
              <dt>MFA</dt>
              <dd>{user.mfaEnabledAt ? 'Enabled' : 'Not enrolled'}</dd>
              <dt>Active sessions</dt>
              <dd>{user.activeSessions}</dd>
            </dl>
          </Card>

          <Card>
            <SectionTitle>
              <span className="row">
                <Lock size={16} aria-hidden="true" /> Private customer data
              </span>
            </SectionTitle>
            <p className="text-sm muted">
              Groups, expenses, repayments and balances belong to the customer and the people they share them with. They are not available in the
              admin portal, and no admin permission can open them.
            </p>
          </Card>
        </div>

        <Card>
          <SectionTitle>Recent security events</SectionTitle>
          {securityEvents.length === 0 ? (
            <p className="text-sm muted">No events recorded.</p>
          ) : (
            <ul className="list text-sm">
              {securityEvents.map((e) => (
                <li key={e.id} className="list-item list-item--tight">
                  <span>
                    <span className="mono">{e.action}</span>
                    {e.actor && e.actor.id !== user.id && <span className="muted"> · by {e.actor.name}</span>}
                  </span>
                  <span className="text-xs muted">
                    {formatDateTime(e.createdAt)}
                    {e.ipAddress && ` · ${e.ipAddress}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Modal open={statusModal !== null} onClose={() => setStatusModal(null)} title={statusModal === 'SUSPENDED' ? `Suspend ${user.name}?` : `Reactivate ${user.name}?`}>
        {statusModal && (
          <StatusForm
            userId={user.id}
            status={statusModal}
            onCancel={() => setStatusModal(null)}
            onDone={() => {
              setStatusModal(null);
              reload();
            }}
          />
        )}
      </Modal>
    </>
  );
}

function StatusForm({ userId, status, onDone, onCancel }: { userId: string; status: 'SUSPENDED' | 'ACTIVE'; onDone: () => void; onCancel: () => void }) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 10) return setError('Give a reason of at least 10 characters.');
    setSaving(true);
    setError(null);
    try {
      await api(`/admin/users/${userId}/status`, { method: 'PATCH', body: { status, reason } });
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setSaving(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="stack" noValidate>
      <p className="confirm__message">
        {status === 'SUSPENDED'
          ? 'The user is signed out everywhere immediately and cannot log in until reactivated. Their group data is kept.'
          : 'The user will be able to log in again.'}
      </p>
      {error && <Alert>{error}</Alert>}
      <Field label="Reason (recorded in the audit log)">
        {({ id }) => <Textarea id={id} required maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
      <div className="actions">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant={status === 'SUSPENDED' ? 'danger' : 'primary'} loading={saving}>
          {status === 'SUSPENDED' ? 'Suspend' : 'Reactivate'}
        </Button>
      </div>
    </form>
  );
}
