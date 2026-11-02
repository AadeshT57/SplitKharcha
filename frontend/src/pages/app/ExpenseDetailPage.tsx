import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { usePageTitle } from '../../components/DocumentTitle';
import { Alert, Badge, Button, CategoryBadge, Card, ConfirmDialog, ErrorState, Modal, Money, SectionTitle, Spinner } from '../../components/ui';
import { CurrencyContext } from '../../lib/currency';
import { api, errorMessage } from '../../lib/api';
import { formatDate, formatDateTime, formatMoney, formatPercent } from '../../lib/format';
import type { Expense, GroupDetail, SplitType } from '../../lib/types';
import { useApi } from '../../lib/useApi';
import { CommentsCard, ReceiptsCard } from './ExpenseExtras';
import { ExpenseForm } from './group/ExpenseForm';

export function ExpenseDetailPage() {
  const { groupId = '', expenseId = '' } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const expenseQuery = useApi<{ expense: Expense }>(`/groups/${groupId}/expenses/${expenseId}`);
  const groupQuery = useApi<{ group: GroupDetail }>(`/groups/${groupId}`);
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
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
        <CommentsCard base={base} readOnly={readOnly} />
      </div>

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
        message="Balances for everyone involved will be recalculated. This cannot be undone."
        confirmLabel="Delete expense"
        danger
        loading={busy}
        error={error}
        onClose={() => {
          setDeleting(false);
          setError(null);
        }}
        onConfirm={async () => {
          setBusy(true);
          try {
            await api(`/groups/${groupId}/expenses/${expenseId}`, { method: 'DELETE' });
            navigate(`/app/groups/${groupId}`, { replace: true });
          } catch (err) {
            setError(errorMessage(err));
            setBusy(false);
          }
        }}
      />
    </CurrencyContext.Provider>
  );
}

const SPLIT_BADGES: Record<SplitType, string> = {
  EQUAL: 'Split equally',
  EXACT: 'Exact amounts',
  PERCENTAGE: 'By percentage',
  SHARES: 'By shares',
  ITEMIZED: 'Itemised bill',
};
