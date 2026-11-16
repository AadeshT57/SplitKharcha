import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { usePageTitle } from '../../components/DocumentTitle';
import { Alert, Badge, Button, CategoryBadge, Card, ConfirmDialog, ErrorState, Input, Modal, Money, SectionTitle, Spinner } from '../../components/ui';
import { CurrencyContext } from '../../lib/currency';
import { api, errorMessage } from '../../lib/api';
import { undoable } from '../../lib/undo';
import { toast } from '../../lib/toast';
import { formatDate, formatDateTime, formatMoney, formatPercent, parseAmount } from '../../lib/format';
import type { Expense, GroupDetail, SplitType } from '../../lib/types';
import { useApi } from '../../lib/useApi';
import { CommentsCard, ReceiptsCard } from './ExpenseExtras';
import { ExpenseForm } from './group/ExpenseForm';
import { SettlementForm, type SettlementPrefill } from './group/SettlementForm';

export function ExpenseDetailPage() {
  const { groupId = '', expenseId = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const expenseQuery = useApi<{ expense: Expense }>(`/groups/${groupId}/expenses/${expenseId}`);
  const groupQuery = useApi<{ group: GroupDetail }>(`/groups/${groupId}`);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [settle, setSettle] = useState<SettlementPrefill | null>(null);
  usePageTitle(expenseQuery.data?.expense.description ?? null);

  if (expenseQuery.loading && !expenseQuery.data) return <Spinner label="Loading expense…" />;
  if (expenseQuery.error?.status === 404) {
    return (
      <Alert>
        This expense doesn’t exist or you don’t have access to it.{' '}
        <Link to={`/app/groups/${groupId}`} className="link--inherit strong">
          Back to group
        </Link>
      </Alert>
    );
  }
  if (expenseQuery.error) return <ErrorState message={expenseQuery.error.message} onRetry={expenseQuery.reload} />;
  const expense = expenseQuery.data?.expense;
  const group = groupQuery.data?.group;
  if (!expense || !user) return null;

  const yourShare = expense.splits.find((s) => s.userId === user.id)?.sharePaise ?? 0;
  const youPaid = expense.paidBy.id === user.id ? expense.amountPaise : 0;
  const base = `/groups/${groupId}/expenses/${expenseId}`;
  const readOnly = Boolean(group?.archivedAt);
  const canUploadReceipts = expense.canEdit || expense.paidBy.id === user.id;
  const nameOf = (id: string) => expense.splits.find((s) => s.userId === id)?.name ?? 'Former member';

  return (
    <CurrencyContext.Provider value={expense.currency}>
      <Link to={`/app/groups/${groupId}`} className="back-link">
        <ArrowLeft size={16} aria-hidden="true" />
        {group?.name ?? 'Back to group'}
      </Link>
      <div className="group-header">
        <div>
          <h1 className="page-title">{expense.description}</h1>
          <div className="row page-meta">
            <span>{formatDate(expense.expenseDate)}</span>
            {expense.category && <CategoryBadge category={expense.category} />}
            <Badge tone="accent">{SPLIT_BADGES[expense.splitType]}</Badge>
            {expense.recurringExpenseId && <Badge>Repeating</Badge>}
            {expense.state === 'DRAFT' && <Badge tone="accent">Open bill</Badge>}
          </div>
        </div>
        {expense.canEdit && (
          <div className="row">
            <Button variant="secondary" onClick={() => setEditing(true)} disabled={!group}>
              Edit
            </Button>
            <Button variant="danger" onClick={() => setDeleting(true)}>
              Delete
            </Button>
          </div>
        )}
      </div>

      {expense.state === 'DRAFT' && group && (
        <OpenBillEditor expense={expense} group={group} onChanged={expenseQuery.reload} />
      )}
      {expense.state !== 'DRAFT' && group && (
        <BillShares
          expense={expense}
          group={group}
          currentUserId={user.id}
          readOnly={readOnly}
          onChanged={expenseQuery.reload}
          onSettle={setSettle}
        />
      )}

      <div className="columns">
        <Card>
          <div className="row-between nowrap">
            <h2 className="section-title">Split</h2>
            <Money paise={expense.amountPaise} large />
          </div>
          <p className="text-sm muted section-head">
            Paid by {expense.paidBy.id === user.id ? 'you' : expense.paidBy.name}
            {expense.foreign && (
              <>
                {' '}
                · originally {formatMoney(expense.foreign.amountMinor, { currency: expense.foreign.currency })} at {expense.foreign.rate} {expense.currency}/
                {expense.foreign.currency}
              </>
            )}
          </p>
          <table className="table table--plain">
            <caption className="sr-only">How this expense is shared</caption>
            <thead>
              <tr>
                <th scope="col">Person</th>
                {expense.splitType === 'PERCENTAGE' && <th scope="col" className="num-cell">Percent</th>}
                {expense.splitType === 'SHARES' && <th scope="col" className="num-cell">Shares</th>}
                <th scope="col">Share</th>
              </tr>
            </thead>
            <tbody>
              {expense.splits.map((s) => (
                <tr key={s.userId}>
                  <td>{s.userId === user.id ? `${s.name} (you)` : s.name}</td>
                  {expense.splitType === 'PERCENTAGE' && <td className="num-cell">{formatPercent(s.basisPoints ?? 0)}</td>}
                  {expense.splitType === 'SHARES' && <td className="num-cell">{s.shares ?? 0}</td>}
                  <td>
                    <Money paise={s.sharePaise} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {expense.items && (
            <div className="divider-top">
              <p className="callout__label">Items</p>
              <table className="table table--plain">
                <caption className="sr-only">Items on the bill</caption>
                <tbody>
                  {expense.items.map((item, i) => (
                    <tr key={i}>
                      <td>
                        {item.name}
                        <div className="muted text-xs">{item.participantIds.map(nameOf).join(', ')}</div>
                      </td>
                      <td>
                        <Money paise={item.amountPaise} />
                      </td>
                    </tr>
                  ))}
                  {(expense.taxTipPaise ?? 0) > 0 && (
                    <tr>
                      <td className="muted">Tax + tip (shared by order size)</td>
                      <td>
                        <Money paise={expense.taxTipPaise ?? 0} />
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
          {expense.notes && (
            <div className="callout divider-top">
              <p className="callout__label">Notes</p>
              <p className="pre-wrap">{expense.notes}</p>
            </div>
          )}
        </Card>
        <Card>
          <SectionTitle>For you</SectionTitle>
          <dl className="summary">
            <div>
              <dt>Your share</dt>
              <dd>
                <Money paise={yourShare} />
              </dd>
            </div>
            <div>
              <dt>You paid</dt>
              <dd>
                <Money paise={youPaid} />
              </dd>
            </div>
            <div className="summary__total">
              <dt>Effect on your balance</dt>
              <dd>
                <Money paise={youPaid - yourShare} signed />
              </dd>
            </div>
          </dl>
          <p className="text-xs muted divider-top">
            Added by {expense.createdBy.name} on {formatDateTime(expense.createdAt)}
            {expense.updatedAt !== expense.createdAt && ` · edited ${formatDateTime(expense.updatedAt)}`}
          </p>
        </Card>
      </div>

      <div className="columns section-gap">
        <ReceiptsCard base={base} canUpload={canUploadReceipts} readOnly={readOnly} onChanged={expenseQuery.reload} />
        <CommentsCard base={base} readOnly={readOnly} members={group?.members ?? []} />
      </div>

      {group && settle && (
        <Modal open onClose={() => setSettle(null)} title="Record a payment">
          <SettlementForm
            group={group}
            currentUserId={user.id}
            prefill={settle}
            onCancel={() => setSettle(null)}
            onSaved={() => {
              setSettle(null);
              expenseQuery.reload();
            }}
          />
        </Modal>
      )}

      {group && (
        <Modal open={editing} onClose={() => setEditing(false)} title="Edit expense" wide>
          <ExpenseForm
            group={group}
            expense={expense}
            currentUserId={user.id}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              expenseQuery.reload();
            }}
          />
        </Modal>
      )}

      <ConfirmDialog
        open={deleting}
        title="Delete this expense?"
        message="Balances will be recalculated. You can undo this for a few seconds."
        confirmLabel="Delete expense"
        danger
        onClose={() => setDeleting(false)}
        onConfirm={() => {
          setDeleting(false);
          undoable(`expense-${expenseId}`, 'Expense will be deleted.', () => {
            void api(`/groups/${groupId}/expenses/${expenseId}`, { method: 'DELETE' })
              .then(() => navigate(`/app/groups/${groupId}`, { replace: true }))
              .catch((err: unknown) => toast.error(errorMessage(err)));
          });
        }}
      />
    </CurrencyContext.Provider>
  );
}

function BillShares({
  expense,
  group,
  currentUserId,
  readOnly,
  onChanged,
  onSettle,
}: {
  expense: Expense;
  group: GroupDetail;
  currentUserId: string;
  readOnly: boolean;
  onChanged: () => void;
  onSettle: (prefill: SettlementPrefill) => void;
}) {
  const [onlyFor, setOnlyFor] = useState(group.members[0]?.id ?? '');
  const rows = expense.coverage ?? expense.splits.map((split) => ({ userId: split.userId, sharePaise: split.sharePaise, paidPaise: 0, pendingPaise: 0 }));
  const mine = rows.find((row) => row.userId === currentUserId);
  const pending = (expense.adjustments ?? []).filter((item) => item.status === 'PENDING');

  return (
    <Card className="card--compact stack-sm section-head">
      <SectionTitle subtitle="Who has paid their share of this bill.">This bill</SectionTitle>
      <ul className="list">
          {rows.map((row) => {
            const name = expense.splits.find((split) => split.userId === row.userId)?.name ?? 'Someone';
            const remaining = Math.max(0, row.sharePaise - row.paidPaise - row.pendingPaise);
            const label = row.userId === expense.paidBy.id ? 'Paid the bill' : remaining === 0 ? 'Paid' : row.paidPaise > 0 || row.pendingPaise > 0 ? 'Partly paid' : 'Still open';
            return (
              <li key={row.userId} className="list-item list-item--nowrap">
                <span>
                  <span className="item-title">{name}</span>
                  <span className="caption">{label}</span>
                </span>
                <span className="text-right text-sm">
                  <Money paise={row.sharePaise} />
                  {row.userId !== expense.paidBy.id && remaining > 0 && row.userId === currentUserId && !readOnly && (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => onSettle({ fromUserId: currentUserId, toUserId: expense.paidBy.id, amountPaise: remaining, expenseId: expense.id })}
                    >
                      Record {formatMoney(remaining, { currency: expense.currency })}
                    </button>
                  )}
                </span>
              </li>
            );
          })}
      </ul>
      {!readOnly && expense.canEdit && (
        <div className="row">
          <label className="row text-sm">
            This was only for
            <select className="control" value={onlyFor} onChange={(e) => setOnlyFor(e.target.value)}>
              {group.members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="secondary"
            onClick={() => {
              void api(`/groups/${group.id}/expenses/${expense.id}/only-for`, { method: 'POST', body: { userId: onlyFor } }).then(
                () => {
                  toast.success('This bill is now entirely theirs.');
                  onChanged();
                },
                (err: unknown) => toast.error(errorMessage(err)),
              );
            }}
          >
            Update split
          </Button>
        </div>
      )}
      {!readOnly && mine && mine.sharePaise > 0 && rows.filter((row) => row.sharePaise > 0).length > 1 && (
        <Button
          variant="ghost"
          onClick={() => {
            void api(`/groups/${group.id}/expenses/${expense.id}/leave-out`, { method: 'POST' }).then(
              () => {
                toast.success('Asked to be taken off this bill.');
                onChanged();
              },
              (err: unknown) => toast.error(errorMessage(err)),
            );
          }}
        >
          I wasn’t part of this
        </Button>
      )}
      {expense.canEdit &&
        pending.map((item) => (
          <div key={item.id} className="row-between">
            <span className="text-sm">{item.requestedBy.name} says they were not part of this.</span>
            <span className="row">
              <Button
                variant="secondary"
                onClick={() => {
                  void api(`/groups/${group.id}/expenses/${expense.id}/adjustments/${item.id}/accept`, { method: 'POST' }).then(
                    () => onChanged(),
                    (err: unknown) => toast.error(errorMessage(err)),
                  );
                }}
              >
                Take them off
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  void api(`/groups/${group.id}/expenses/${expense.id}/adjustments/${item.id}/decline`, { method: 'POST' }).then(
                    () => onChanged(),
                    (err: unknown) => toast.error(errorMessage(err)),
                  );
                }}
              >
                Keep them on
              </Button>
            </span>
          </div>
        ))}
    </Card>
  );
}

function OpenBillEditor({ expense, group, onChanged }: { expense: Expense; group: GroupDetail; onChanged: () => void }) {
  const [items, setItems] = useState(expense.items ?? []);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const here = (expense.draftParticipantIds ?? []).filter((id) => group.members.some((member) => member.id === id));
  const [people, setPeople] = useState<string[]>(here.length > 0 ? here : group.members.map((member) => member.id));

  function save(next = items) {
    void api(`/groups/${group.id}/expenses/${expense.id}/bill`, { method: 'PATCH', body: { items: next } }).then(
      () => onChanged(),
      (err: unknown) => toast.error(errorMessage(err)),
    );
  }

  return (
    <Card className="card--compact stack-sm section-head">
      <SectionTitle subtitle="Each person ticks what they had. Lock the bill when the check arrives.">Open bill</SectionTitle>
      <ul className="stack-sm">
        {items.map((item, index) => (
          <li key={`${item.name}-${index}`} className="text-sm">
            {item.name} · <Money paise={item.amountPaise} /> · {item.participantIds.length} people
          </li>
        ))}
      </ul>
      <div className="row">
        <Input aria-label="Item" placeholder="Item" value={name} onChange={(e) => setName(e.target.value)} />
        <Input aria-label="Amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </div>
      <div className="row">
        {group.members.map((member) => (
          <label key={member.id} className="row text-sm">
            <input
              type="checkbox"
              className="checkbox"
              checked={people.includes(member.id)}
              onChange={(e) => setPeople((current) => (e.target.checked ? [...current, member.id] : current.filter((id) => id !== member.id)))}
            />
            {member.name}
          </label>
        ))}
      </div>
      <div className="row">
        <Button
          variant="secondary"
          onClick={() => {
            const paise = parseAmount(amount, group.currency);
            if (!name.trim() || !paise || people.length === 0) {
              toast.error('Name the item, enter an amount, and choose who had it.');
              return;
            }
            const next = [...items, { name: name.trim(), amountPaise: paise, participantIds: people }];
            setItems(next);
            setName('');
            setAmount('');
            save(next);
          }}
        >
          Add item
        </Button>
        {expense.canEdit && (
          <Button
            onClick={() => {
              void api(`/groups/${group.id}/expenses/${expense.id}/lock`, { method: 'POST' }).then(
                () => {
                  toast.success('Bill locked.');
                  onChanged();
                },
                (err: unknown) => toast.error(errorMessage(err)),
              );
            }}
          >
            Lock bill
          </Button>
        )}
      </div>
    </Card>
  );
}

const SPLIT_BADGES: Record<SplitType, string> = {
  EQUAL: 'Split equally',
  EXACT: 'Exact amounts',
  PERCENTAGE: 'By percentage',
  SHARES: 'By shares',
  ITEMIZED: 'Itemised bill',
};
