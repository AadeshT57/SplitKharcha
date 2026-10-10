import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { Alert, Badge, Button, Card, ErrorState, Field, Modal, Money, SectionTitle, Spinner, Textarea, TextField } from '../../components/ui';
import { ApiError, api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime, formatMoney, titleCase } from '../../lib/format';
import type { AdminUser, GroupRole } from '../../lib/types';
import { useApi } from '../../lib/useApi';
import { statusTone } from './adminUtils';

type UserDetail = AdminUser & {
  updatedAt: string;
  counts: { groups: number; expensesCreated: number; settlementsRecorded: number };
  activeSessions: number;
  groups: Array<{ id: string; name: string; archived: boolean; memberCount: number; role: GroupRole; joinedAt: string }>;
};
type SecurityEvent = { id: string; action: string; createdAt: string; ipAddress: string | null; metadata: Record<string, unknown> | null; actor: { id: string; name: string } | null };

export function AdminUserDetailPage() {
  const { userId = '' } = useParams();
  const { user: me } = useAuth();
  const { data, error, loading, reload } = useApi<{ user: UserDetail; securityEvents: SecurityEvent[] }>(`/admin/users/${userId}`);
  const [statusModal, setStatusModal] = useState<'SUSPENDED' | 'ACTIVE' | null>(null);
  const [accessGroup, setAccessGroup] = useState<{ id: string; name: string } | null>(null);

  if (loading && !data) return <Spinner label="Loading user…" />;
  if (error?.status === 404) return <Alert>User not found.</Alert>;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;
  const { user, securityEvents } = data;
  const manageable = user.role === 'CUSTOMER' && user.id !== me?.id;

  return (
    <>
      <Link to="/admin/users" className="back-link">
        ← All users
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
              <dt>Groups</dt>
              <dd>{user.counts.groups}</dd>
              <dt>Expenses added</dt>
              <dd>{user.counts.expensesCreated}</dd>
              <dt>Repayments recorded</dt>
              <dd>{user.counts.settlementsRecorded}</dd>
            </dl>
          </Card>

          <Card>
            <SectionTitle subtitle="Metadata only. Viewing a group’s expenses or balances requires an exceptional-access request with a recorded justification.">
              Group memberships
            </SectionTitle>
            {user.groups.length === 0 ? (
              <p className="text-sm muted">Not a member of any group.</p>
            ) : (
              <ul className="list">
                {user.groups.map((g) => (
                  <li key={g.id} className="list-item list-item--tight text-sm">
                    <span>
                      <span className="strong">{g.name}</span> {g.archived && <Badge>Archived</Badge>}
                      <span className="caption">
                        {titleCase(g.role)} · {g.memberCount} members · joined {formatDate(g.joinedAt)}
                      </span>
                    </span>
                    {me?.permissions.includes('admin.financial.exceptionalAccess') && (
                      <Button variant="ghost" onClick={() => setAccessGroup({ id: g.id, name: g.name })}>
                        Exceptional access…
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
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

      <Modal open={accessGroup !== null} onClose={() => setAccessGroup(null)} title="Exceptional financial access" wide>
        {accessGroup && <FinancialAccess group={accessGroup} onClose={() => setAccessGroup(null)} />}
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

type AccessResult = {
  group: { id: string; name: string; archived: boolean; createdAt: string };
  members: Array<{ id: string; name: string; role: GroupRole; netPaise: number }>;
  suggestedTransfers: Array<{ fromUserId: string; toUserId: string; amountPaise: number }>;
  expenses: Array<{ id: string; description: string; amountPaise: number; expenseDate: string; splitType: string; paidBy: { id: string; name: string } }>;
  settlements: Array<{ id: string; amountPaise: number; settledOn: string; fromUser: { id: string; name: string }; toUser: { id: string; name: string } }>;
};

function FinancialAccess({ group, onClose }: { group: { id: string; name: string }; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [ticket, setTicket] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AccessResult | null>(null);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (reason.trim().length < 20) return setError('Describe the justification in at least 20 characters.');
    setLoading(true);
    setError(null);
    try {
      setResult(
        await api<AccessResult>(`/admin/groups/${group.id}/financial-access`, {
          method: 'POST',
          body: { reason, ...(ticket.trim() ? { ticketReference: ticket.trim() } : {}) },
        }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  if (!result) {
    return (
      <form onSubmit={onSubmit} className="stack" noValidate>
        <Alert tone="warning">
          You are about to view private financial records for <strong>{group.name}</strong>. This access is recorded in the audit log with your name and
          justification. Use it only for support or compliance cases.
        </Alert>
        {error && <Alert>{error}</Alert>}
        <Field label="Justification">{({ id }) => <Textarea id={id} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
        <TextField label="Ticket reference (optional)" maxLength={100} value={ticket} onChange={(e) => setTicket(e.target.value)} />
        <div className="actions">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" loading={loading}>
            Record and view
          </Button>
        </div>
      </form>
    );
  }

  const nameOf = new Map(result.members.map((m) => [m.id, m.name]));
  return (
    <div className="stack-lg text-sm">
      <Alert tone="info">This access has been recorded in the audit log.</Alert>
      <section className="stack-sm">
        <h3 className="strong">Balances</h3>
        <dl className="summary">
          {result.members.map((m) => (
            <div key={m.id}>
              <dt>
                {m.name} <span className="text-xs muted">({titleCase(m.role)})</span>
              </dt>
              <dd>
                <Money paise={m.netPaise} signed />
              </dd>
            </div>
          ))}
        </dl>
        {result.suggestedTransfers.length > 0 && (
          <ul className="text-xs muted">
            {result.suggestedTransfers.map((t) => (
              <li key={`${t.fromUserId}-${t.toUserId}`}>
                {nameOf.get(t.fromUserId) ?? 'Former member'} → {nameOf.get(t.toUserId) ?? 'Former member'}: {formatMoney(t.amountPaise)}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="stack-sm">
        <h3 className="strong">Expenses ({result.expenses.length})</h3>
        <ul className="panel-list panel-list--scroll">
          {result.expenses.map((e) => (
            <li key={e.id} className="list-item list-item--nowrap">
              <span>
                {e.description}
                <span className="caption">
                  {formatDate(e.expenseDate)} · {e.paidBy.name} paid · {titleCase(e.splitType)}
                </span>
              </span>
              <Money paise={e.amountPaise} />
            </li>
          ))}
        </ul>
      </section>
      <section className="stack-sm">
        <h3 className="strong">Repayments ({result.settlements.length})</h3>
        <ul className="panel-list panel-list--scroll">
          {result.settlements.map((s) => (
            <li key={s.id} className="list-item list-item--nowrap">
              <span>
                {s.fromUser.name} → {s.toUser.name}
                <span className="caption">{formatDate(s.settledOn)}</span>
              </span>
              <Money paise={s.amountPaise} />
            </li>
          ))}
        </ul>
      </section>
      <div className="actions">
        <Button onClick={onClose}>Close</Button>
      </div>
    </div>
  );
}
