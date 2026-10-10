import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../../auth/AuthContext';
import { Alert, Badge, Button, ConfirmDialog, ErrorState, Field, Modal, Money, Select, Spinner, Tabs, TextField } from '../../../components/ui';
import { CurrencyContext } from '../../../lib/currency';
import { api, apiUrl, errorMessage } from '../../../lib/api';
import { CURRENCY_CODES } from '../../../lib/format';
import type { GroupDetail } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';
import { ActivityTab } from './ActivityTab';
import { BalancesTab } from './BalancesTab';
import { RecurringTab } from './RecurringTab';
import { ExpenseForm } from './ExpenseForm';
import { ExpensesTab } from './ExpensesTab';
import { MembersTab } from './MembersTab';
import { SettlementForm, type SettlementPrefill } from './SettlementForm';
import { SettlementsTab } from './SettlementsTab';

type Tab = 'expenses' | 'balances' | 'settlements' | 'recurring' | 'activity' | 'members';

export function GroupDetailPage() {
  const { groupId = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi<{ group: GroupDetail }>(`/groups/${groupId}`);
  const [tab, setTab] = useState<Tab>('expenses');
  const [addingExpense, setAddingExpense] = useState(false);
  const [settlement, setSettlement] = useState<{ prefill: SettlementPrefill | null } | null>(null);
  const [editing, setEditing] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // Bumped after any write so every tab re-fetches.
  const [refreshKey, setRefreshKey] = useState(0);
  const refreshAll = () => {
    setRefreshKey((k) => k + 1);
    reload();
  };

  if (loading && !data) return <Spinner label="Loading group…" />;
  if (error?.status === 404) {
    return (
      <Alert>
        This group doesn’t exist or you’re not a member.{' '}
        <Link to="/app/groups" className="link--inherit strong">
          Back to groups
        </Link>
      </Alert>
    );
  }
  if (error && !data) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data || !user) return null;

  const group = data.group;
  const isOwner = group.myRole === 'OWNER';
  const archived = group.archivedAt !== null;

  async function toggleArchive() {
    setBusy(true);
    setActionError(null);
    try {
      await api(`/groups/${group.id}/${archived ? 'restore' : 'archive'}`, { method: 'POST' });
      setArchiveOpen(false);
      refreshAll();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <CurrencyContext.Provider value={group.currency}>
      <Link to="/app/groups" className="back-link">
        ← All groups
      </Link>
      <div className="group-header">
        <div>
          <div className="row">
            <h1 className="page-title">{group.name}</h1>
            {archived && <Badge>Archived</Badge>}
            {isOwner && <Badge tone="gold">Owner</Badge>}
            <Badge>{group.currency}</Badge>
          </div>
          {group.description && <p className="page-description">{group.description}</p>}
          <p className="page-meta">
            <Money paise={group.totalSpentPaise} /> spent across {group.expenseCount} expense{group.expenseCount === 1 ? '' : 's'} · {group.members.length} member
            {group.members.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="row">
          {!archived && (
            <>
              <Button onClick={() => setAddingExpense(true)}>Add expense</Button>
              <Button variant="secondary" onClick={() => setSettlement({ prefill: null })} disabled={group.members.length < 2}>
                Record repayment
              </Button>
            </>
          )}
          {isOwner && !archived && (
            <Button variant="ghost" onClick={() => setEditing(true)}>
              Edit
            </Button>
          )}
          {isOwner && (
            <Button variant="ghost" onClick={() => setArchiveOpen(true)}>
              {archived ? 'Restore' : 'Archive'}
            </Button>
          )}
          <details className="menu">
            <summary className="btn btn--ghost">Export</summary>
            <div className="menu__list" role="menu">
              <a role="menuitem" href={apiUrl(`/groups/${group.id}/export?kind=expenses`)} download>
                Expenses (CSV)
              </a>
              <a role="menuitem" href={apiUrl(`/groups/${group.id}/export?kind=settlements`)} download>
                Repayments (CSV)
              </a>
              <Link role="menuitem" to={`/app/groups/${group.id}/report`}>
                Printable report (PDF)
              </Link>
            </div>
          </details>
        </div>
      </div>

      {archived && (
        <div className="section-head">
          <Alert tone="warning">This group is archived and read-only. {isOwner ? 'Restore it to make changes.' : 'Ask an owner to restore it.'}</Alert>
        </div>
      )}

      <Tabs
        tabs={[
          { id: 'expenses', label: 'Expenses' },
          { id: 'balances', label: 'Balances' },
          { id: 'settlements', label: 'Repayments' },
          { id: 'recurring', label: 'Repeating' },
          { id: 'activity', label: 'Activity' },
          { id: 'members', label: 'Members' },
        ]}
        active={tab}
        onChange={setTab}
      />

      <div role="tabpanel">
        {tab === 'expenses' && <ExpensesTab group={group} refreshKey={refreshKey} />}
        {tab === 'balances' && (
          <BalancesTab
            group={group}
            currentUserId={user.id}
            refreshKey={refreshKey}
            onSettle={archived ? undefined : (prefill) => setSettlement({ prefill })}
          />
        )}
        {tab === 'settlements' && <SettlementsTab group={group} refreshKey={refreshKey} onChanged={refreshAll} />}
        {tab === 'recurring' && (
          <RecurringTab group={group} refreshKey={refreshKey} onChanged={refreshAll} {...(archived ? {} : { onAdd: () => setAddingExpense(true) })} />
        )}
        {tab === 'activity' && <ActivityTab group={group} currentUserId={user.id} refreshKey={refreshKey} />}
        {tab === 'members' && (
          <MembersTab
            group={group}
            currentUserId={user.id}
            onChanged={refreshAll}
            onLeft={() => navigate('/app/groups', { replace: true })}
          />
        )}
      </div>

      <Modal open={addingExpense} onClose={() => setAddingExpense(false)} title="Add an expense" wide>
        <ExpenseForm
          group={group}
          currentUserId={user.id}
          onCancel={() => setAddingExpense(false)}
          onSaved={() => {
            setAddingExpense(false);
            refreshAll();
          }}
        />
      </Modal>

      <Modal open={settlement !== null} onClose={() => setSettlement(null)} title="Record a repayment">
        <SettlementForm
          group={group}
          currentUserId={user.id}
          prefill={settlement?.prefill ?? null}
          onCancel={() => setSettlement(null)}
          onSaved={() => {
            setSettlement(null);
            refreshAll();
          }}
        />
      </Modal>

      <Modal open={editing} onClose={() => setEditing(false)} title="Edit group">
        <EditGroupForm
          group={group}
          onDone={() => {
            setEditing(false);
            refreshAll();
          }}
          onCancel={() => setEditing(false)}
        />
      </Modal>

      <ConfirmDialog
        open={archiveOpen}
        title={archived ? 'Restore group?' : 'Archive group?'}
        message={
          archived
            ? 'Members will be able to add expenses and repayments again.'
            : 'The group becomes read-only. Balances and history are kept, and you can restore it at any time.'
        }
        confirmLabel={archived ? 'Restore' : 'Archive'}
        loading={busy}
        error={actionError}
        onConfirm={() => void toggleArchive()}
        onClose={() => setArchiveOpen(false)}
      />
    </CurrencyContext.Provider>
  );
}

function EditGroupForm({ group, onDone, onCancel }: { group: GroupDetail; onDone: () => void; onCancel: () => void }) {
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description ?? '');
  const [currency, setCurrency] = useState(group.currency);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="stack"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return setError('Name is required.');
        setSaving(true);
        try {
          await api(`/groups/${group.id}`, {
            method: 'PATCH',
            body: { name, description: description || null, ...(currency !== group.currency ? { currency } : {}) },
          });
          onDone();
        } catch (err) {
          setError(errorMessage(err));
        } finally {
          setSaving(false);
        }
      }}
    >
      {error && <Alert>{error}</Alert>}
      <TextField label="Group name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <TextField label="Description" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
      <Field label="Currency" hint="Can only be changed before any expenses or repayments are added.">
        {({ id, describedBy }) => (
          <Select id={id} aria-describedby={describedBy} value={currency} onChange={(e) => setCurrency(e.target.value)} disabled={group.expenseCount > 0}>
            {CURRENCY_CODES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div className="actions">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={saving}>
          Save
        </Button>
      </div>
    </form>
  );
}
