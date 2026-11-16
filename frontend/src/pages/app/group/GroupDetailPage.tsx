import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  ChevronDown,
  Download,
  FileSpreadsheet,
  HandCoins,
  MessageSquareText,
  Pencil,
  Plus,
  Printer,
  Receipt,
  Repeat,
  Scale,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../../auth/AuthContext';
import { usePageTitle } from '../../../components/DocumentTitle';
import { Alert, Badge, Button, ConfirmDialog, ErrorState, Field, Modal, Money, Select, Skeleton, TextField } from '../../../components/ui';
import { CurrencyContext } from '../../../lib/currency';
import { cx } from '../../../lib/cx';
import { api, apiUrl, errorMessage } from '../../../lib/api';
import { archiveOfferDismissed, dismissArchiveOffer } from '../../../lib/localPrefs';
import { toast } from '../../../lib/toast';
import { CURRENCY_CODES } from '../../../lib/format';
import type { BalancesResponse, GroupDetail } from '../../../lib/types';
import { upiPayLink } from '../../../lib/upi';
import { useApi } from '../../../lib/useApi';
import { ActivityTab } from './ActivityTab';
import { BalancesTab } from './BalancesTab';
import { RecurringTab } from './RecurringTab';
import { ExpenseForm } from './ExpenseForm';
import { ExpensesTab } from './ExpensesTab';
import { LivingPanel } from './LivingPanel';
import { MembersTab } from './MembersTab';
import { SettlementForm, type SettlementPrefill } from './SettlementForm';
import { SettlementsTab } from './SettlementsTab';

const TABS = ['expenses', 'balances', 'settlements', 'recurring', 'activity', 'members'] as const;
type Tab = (typeof TABS)[number];
const PHONE_MORE: Tab[] = ['recurring', 'activity', 'members'];
const TAB_TITLES: Record<Tab, string> = {
  expenses: 'Expenses',
  balances: 'Balances',
  settlements: 'Payments',
  recurring: 'Repeating',
  activity: 'Activity',
  members: 'Members',
};

export function GroupDetailPage() {
  const { groupId = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const { data, error, loading, reload } = useApi<{ group: GroupDetail }>(`/groups/${groupId}`);
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(() => (TABS.includes(searchParams.get('tab') as Tab) ? (searchParams.get('tab') as Tab) : 'expenses'));
  const [addingExpense, setAddingExpense] = useState(false);
  const [settlement, setSettlement] = useState<{ prefill: SettlementPrefill | null } | null>(null);
  const [editing, setEditing] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [offerHidden, setOfferHidden] = useState(() => archiveOfferDismissed(groupId));
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  // Bumped after any write so every tab re-fetches.
  const [refreshKey, setRefreshKey] = useState(0);
  const [billOpen, setBillOpen] = useState(false);
  const [here, setHere] = useState<string[]>([]);
  const [openingBill, setOpeningBill] = useState(false);
  const balances = useApi<BalancesResponse>(`/groups/${groupId}/balances?r=${refreshKey}`);
  usePageTitle(data?.group ? `${TAB_TITLES[tab]} · ${data.group.name}` : null);
  const refreshAll = () => {
    setRefreshKey((k) => k + 1);
    reload();
  };

  if (loading && !data) return <Skeleton rows={6} label="Loading group" />;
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
  const settled = Boolean(balances.data) && (balances.data?.suggestedTransfers ?? []).every((t) => t.amountPaise - t.pendingPaise <= 0);
  const offerArchive = isOwner && !archived && group.expenseCount > 0 && settled && !offerHidden;
  const payable = (balances.data?.suggestedTransfers ?? []).filter((t) => {
    const remaining = t.amountPaise - t.pendingPaise;
    return !archived && t.fromUserId === user.id && Boolean(t.toUpiId) && remaining > 0;
  });

  async function openBill() {
    if (here.length === 0) {
      toast.error('Choose who is here.');
      return;
    }
    setOpeningBill(true);
    try {
      const res = await api<{ expenseId: string }>(`/groups/${group.id}/bills`, { method: 'POST', body: { participantIds: here } });
      setBillOpen(false);
      navigate(`/app/groups/${group.id}/expenses/${res.expenseId}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setOpeningBill(false);
    }
  }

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
        <ArrowLeft size={16} aria-hidden="true" />
        All groups
      </Link>
      <div className="group-header">
        <div>
          <div className="row">
            <h1 className="page-title">{group.name}</h1>
            {archived && <Badge>Archived</Badge>}
            {isOwner && <Badge tone="primary">Owner</Badge>}
            <Badge>{group.currency}</Badge>
          </div>
          {group.description && <p className="page-description">{group.description}</p>}
          <p className="page-meta">
            <Money paise={group.totalSpentPaise} /> spent across {group.expenseCount} expense{group.expenseCount === 1 ? '' : 's'} · {group.members.length} member
            {group.members.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="row group-header__actions">
          {!archived && (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  setHere(group.members.map((member) => member.id));
                  setBillOpen(true);
                }}
              >
                Open a bill
              </Button>
              <Button className="group-header__add" onClick={() => setAddingExpense(true)}>
                <Plus size={16} aria-hidden="true" />
                Add expense
              </Button>
              <Button variant="secondary" onClick={() => setSettlement({ prefill: null })} disabled={group.members.length < 2}>
                <HandCoins size={16} aria-hidden="true" />
                Record payment
              </Button>
            </>
          )}
          {isOwner && !archived && (
            <Button variant="ghost" onClick={() => setEditing(true)}>
              <Pencil size={16} aria-hidden="true" />
              Edit
            </Button>
          )}
          {isOwner && (
            <Button variant="ghost" onClick={() => setArchiveOpen(true)}>
              {archived ? <ArchiveRestore size={16} aria-hidden="true" /> : <Archive size={16} aria-hidden="true" />}
              {archived ? 'Restore' : 'Archive'}
            </Button>
          )}
          <details className="menu">
            <summary className="btn btn--ghost">
              <Download size={16} aria-hidden="true" />
              Export
              <ChevronDown size={14} aria-hidden="true" className="menu__chevron" />
            </summary>
            <div className="menu__list" role="menu">
              <a role="menuitem" href={apiUrl(`/groups/${group.id}/export?kind=expenses`)} download>
                <FileSpreadsheet size={16} aria-hidden="true" />
                Expenses (CSV)
              </a>
              <a role="menuitem" href={apiUrl(`/groups/${group.id}/export?kind=settlements`)} download>
                <FileSpreadsheet size={16} aria-hidden="true" />
                Payments (CSV)
              </a>
              <Link role="menuitem" to={`/app/groups/${group.id}/report`}>
                <Printer size={16} aria-hidden="true" />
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

      {group.repaymentsAwaitingMe > 0 && tab !== 'settlements' && (
        <div className="section-head">
          <Alert tone="warning">
            <div className="row-between">
              <span>
                {group.repaymentsAwaitingMe === 1 ? 'Someone recorded paying you.' : `${group.repaymentsAwaitingMe} payments to you are awaiting confirmation.`}{' '}
                Balances update once you confirm.
              </span>
              <Button variant="secondary" onClick={() => setTab('settlements')}>
                Review
              </Button>
            </div>
          </Alert>
        </div>
      )}

      <LivingPanel group={group} refreshKey={refreshKey} onChanged={refreshAll} />

      {payable.length > 0 && (
        <div className="section-head stack-sm">
          {payable.map((t) => {
            const remaining = t.amountPaise - t.pendingPaise;
            return (
              <Alert key={`${t.fromUserId}-${t.toUserId}`} tone="info">
                <div className="row-between">
                  <span>
                    You owe <strong>{t.toName}</strong> <Money paise={remaining} />. Pay in your UPI app, then record the payment so they can confirm it.
                  </span>
                  <a className="btn btn--primary" href={upiPayLink({ payeeVpa: t.toUpiId!, payeeName: t.toName, amountPaise: remaining, note: `SplitKharcha: ${group.name}` })}>
                    Pay via UPI
                  </a>
                </div>
              </Alert>
            );
          })}
        </div>
      )}

      {offerArchive && (
        <div className="section-head">
          <Alert tone="info">
            <div className="row-between">
              <span>Everyone is settled. Archive this group to move it out of your active list.</span>
              <span className="row">
                <Button
                  variant="secondary"
                  onClick={() => {
                    dismissArchiveOffer(group.id);
                    setOfferHidden(true);
                  }}
                >
                  Not now
                </Button>
                <Button onClick={() => setArchiveOpen(true)}>Archive</Button>
              </span>
            </div>
          </Alert>
        </div>
      )}

      <GroupTabBar
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'expenses', label: 'Expenses', icon: Receipt },
          { id: 'balances', label: 'Balances', icon: Scale },
          { id: 'settlements', label: group.repaymentsAwaitingMe > 0 ? `Payments (${group.repaymentsAwaitingMe})` : 'Payments', icon: HandCoins },
          { id: 'recurring', label: 'Repeating', icon: Repeat },
          { id: 'activity', label: 'Activity', icon: MessageSquareText },
          { id: 'members', label: 'Members', icon: UsersRound },
        ]}
      />

      <div role="tabpanel">
        {tab === 'expenses' && <ExpensesTab group={group} refreshKey={refreshKey} {...(archived ? {} : { onAdd: () => setAddingExpense(true) })} />}
        {tab === 'balances' && (
          <BalancesTab
            group={group}
            currentUserId={user.id}
            refreshKey={refreshKey}
            onSettle={archived ? undefined : (prefill) => setSettlement({ prefill })}
            onReviewRepayments={() => setTab('settlements')}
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

      {!archived && (
        <button type="button" className="group-fab" onClick={() => setAddingExpense(true)}>
          <Plus size={18} aria-hidden="true" />
          Add
        </button>
      )}

      <Modal open={billOpen} onClose={() => setBillOpen(false)} title="Who is here?">
        <div className="stack">
          <p className="text-sm">The bill starts with the people at the table. You can change a line later.</p>
          <div className="stack-sm">
            {group.members.map((member) => (
              <label key={member.id} className="row text-sm">
                <input
                  type="checkbox"
                  className="checkbox"
                  checked={here.includes(member.id)}
                  onChange={(e) => setHere((current) => (e.target.checked ? [...current, member.id] : current.filter((id) => id !== member.id)))}
                />
                {member.name}
              </label>
            ))}
          </div>
          <div className="row">
            <Button onClick={() => void openBill()} loading={openingBill}>
              Start the bill
            </Button>
            <Button variant="ghost" onClick={() => setBillOpen(false)}>
              Cancel
            </Button>
          </div>
        </div>
      </Modal>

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

      <Modal open={settlement !== null} onClose={() => setSettlement(null)} title="Record a payment">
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
            ? 'Members will be able to add expenses and payments again.'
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
  const [kind, setKind] = useState(group.kind);
  const [saving, setSaving] = useState(false);

  return (
    <form
      className="stack"
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) {
          toast.error('Name is required.');
          return;
        }
        setSaving(true);
        try {
          await api(`/groups/${group.id}`, {
            method: 'PATCH',
            body: { name, description: description || null, kind, ...(currency !== group.currency ? { currency } : {}) },
          });
          onDone();
        } catch (err) {
          toast.error(errorMessage(err));
        } finally {
          setSaving(false);
        }
      }}
    >
      <TextField label="Group name" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      <TextField label="Description" maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />
      <Field label="What kind of group">
        {({ id }) => (
          <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as GroupDetail['kind'])}>
            <option value="GENERAL">General</option>
            <option value="TRIP">Trip</option>
            <option value="HOME">Household</option>
          </Select>
        )}
      </Field>
      <Field label="Currency" hint="Can only be changed before any expenses or payments are added.">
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

function GroupTabBar({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: Tab; label: string; icon: LucideIcon }>;
  active: Tab;
  onChange: (tab: Tab) => void;
}) {
  const extra = tabs.filter((item) => PHONE_MORE.includes(item.id));
  const extraActive = extra.some((item) => item.id === active);
  const current = tabs.find((item) => item.id === active);
  return (
    <div className="group-tabbar" role="tablist" aria-label="Group sections">
      {tabs.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active === item.id}
            className={cx('group-tab', PHONE_MORE.includes(item.id) && 'group-tab--extra', active === item.id && 'is-active')}
            onClick={() => onChange(item.id)}
          >
            <Icon size={16} aria-hidden="true" />
            {item.label}
          </button>
        );
      })}
      <details className="group-tabbar__more">
        <summary className={cx('group-tab', extraActive && 'is-active')}>{extraActive && current ? current.label : 'More'}</summary>
        <div className="group-tabbar__menu">
          {extra.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={cx('group-tab', active === item.id && 'is-active')}
                onClick={(event) => {
                  onChange(item.id);
                  event.currentTarget.closest('details')?.removeAttribute('open');
                }}
              >
                <Icon size={16} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>
      </details>
    </div>
  );
}
