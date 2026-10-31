import { BellRing, Check, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Alert, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Modal, Money, PaginationControls, Spinner, TextField } from '../../../components/ui';
import { ApiError, api, errorMessage } from '../../../lib/api';
import { formatDate, formatMoney as formatAmount } from '../../../lib/format';
import type { GroupDetail, Pagination, PaymentMethod, Settlement } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';

/** Earlier repayments have no known method (OTHER), so they get no phrase. */
const METHOD_PHRASES: Record<PaymentMethod, string> = {
  CASH: ' in cash',
  UPI: ' by UPI',
  BANK_TRANSFER: ' by bank transfer',
  CARD: ' by card',
  OTHER: '',
};
const methodPhrase = (s: Settlement) => METHOD_PHRASES[s.method];

function StatusBadge({ s }: { s: Settlement }) {
  if (s.status === 'PENDING') return <Badge tone="warning">Awaiting {s.toUser.name.split(' ')[0]}</Badge>;
  if (s.status === 'REJECTED') return <Badge tone="negative">Not received</Badge>;
  return null;
}

export function SettlementsTab({ group, refreshKey, onChanged }: { group: GroupDetail; refreshKey: number; onChanged: () => void }) {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<{ settlements: Settlement[]; awaitingYou: number; pagination: Pagination }>(
    `/groups/${group.id}/settlements?page=${page}&r=${refreshKey}`,
  );
  const formatMoney = (minor: number) => formatAmount(minor, { currency: group.currency });
  const [toDelete, setToDelete] = useState<Settlement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [toReject, setToReject] = useState<Settlement | null>(null);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toConfirm, setToConfirm] = useState<Settlement | null>(null);
  const [notice, setNotice] = useState<{ tone: 'success' | 'info'; text: string } | null>(null);

  async function confirm() {
    if (!toConfirm) return;
    setBusyId(toConfirm.id);
    setActionError(null);
    try {
      await api(`/groups/${group.id}/settlements/${toConfirm.id}/confirm`, { method: 'POST' });
      setToConfirm(null);
      onChanged();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  async function askToConfirm(s: Settlement) {
    setBusyId(s.id);
    setActionError(null);
    setNotice(null);
    try {
      await api(`/groups/${group.id}/settlements/${s.id}/ask-to-confirm`, { method: 'POST' });
      setNotice({ tone: 'success', text: `We emailed ${s.toUser.name} to confirm the ${formatMoney(s.amountPaise)} repayment.` });
      reload();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ASK_TO_CONFIRM_TOO_SOON') {
        const retryAt = (err.details as { retryAt?: string } | undefined)?.retryAt;
        setNotice({
          tone: 'info',
          text: `${s.toUser.name} was emailed recently. You can ask again${retryAt ? ` after ${new Date(retryAt).toLocaleString()}` : ' tomorrow'}.`,
        });
      } else {
        setActionError(errorMessage(err));
      }
    } finally {
      setBusyId(null);
    }
  }

  async function reject(e: FormEvent) {
    e.preventDefault();
    if (!toReject) return;
    setBusyId(toReject.id);
    setActionError(null);
    try {
      await api(`/groups/${group.id}/settlements/${toReject.id}/reject`, { method: 'POST', body: { reason: reason.trim() || undefined } });
      setToReject(null);
      setReason('');
      onChanged();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  }

  if (loading && !data) return <Spinner label="Loading repayments…" />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;

  if (data.settlements.length === 0) {
    return <EmptyState title="No repayments yet" description="When someone pays back what they owe, record it here so balances stay accurate." />;
  }

  return (
    <>
      {data.awaitingYou > 0 && (
        <Alert tone="warning">
          {data.awaitingYou === 1 ? 'One repayment is' : `${data.awaitingYou} repayments are`} waiting for you to confirm. Check that you
          actually received the money (in your account, or in hand for cash), then confirm it so balances update.
        </Alert>
      )}
      {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
      {actionError && !toReject && !toConfirm && <Alert>{actionError}</Alert>}
      <ul className="panel-list">
        {data.settlements.map((s) => (
          <li key={s.id} className={s.status === 'CONFIRMED' ? 'list-item' : `list-item list-item--${s.status.toLowerCase()}`}>
            <span className="min-w-0 text-sm">
              <span className="block row">
                <span>
                  <strong>{s.fromUser.name}</strong> paid <strong>{s.toUser.name}</strong>
                  {methodPhrase(s)}
                </span>
                <StatusBadge s={s} />
              </span>
              <span className="caption">
                {formatDate(s.settledOn)} · recorded by {s.createdBy.name}
                {s.reference && ` · Ref ${s.reference}`}
                {s.note && ` · ${s.note}`}
              </span>
              {s.status === 'PENDING' && !s.canRespond && (
                <span className="caption block">Doesn’t count towards balances until {s.toUser.name} confirms it.</span>
              )}
              {s.status === 'REJECTED' && (
                <span className="caption block">
                  {s.toUser.name} said this didn’t arrive{s.rejectReason ? `: “${s.rejectReason}”` : '.'} It doesn’t count towards balances.
                </span>
              )}
            </span>
            <span className="row">
              <Money paise={s.amountPaise} />
              {s.canRespond && (
                <>
                  <Button variant="secondary" disabled={busyId === s.id} onClick={() => setToConfirm(s)}>
                    <Check size={16} aria-hidden="true" /> Confirm
                  </Button>
                  <Button variant="ghost" disabled={busyId === s.id} onClick={() => setToReject(s)}>
                    <X size={16} aria-hidden="true" /> Not received
                  </Button>
                </>
              )}
              {s.canAskToConfirm && (
                <Button variant="ghost" loading={busyId === s.id} onClick={() => void askToConfirm(s)}>
                  <BellRing size={16} aria-hidden="true" /> Ask to confirm
                </Button>
              )}
              {s.canDelete && (
                <Button variant="ghost" onClick={() => setToDelete(s)} aria-label={`Delete repayment of ${formatMoney(s.amountPaise)}`}>
                  Delete
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <PaginationControls page={data.pagination.page} totalPages={data.pagination.totalPages} onChange={setPage} />

      <Modal
        open={toReject !== null}
        onClose={() => {
          setToReject(null);
          setReason('');
          setActionError(null);
        }}
        title="Mark as not received?"
      >
        <form onSubmit={reject} className="stack" noValidate>
          {actionError && <Alert>{actionError}</Alert>}
          <p className="text-sm">
            {toReject && `${toReject.fromUser.name} will be told the ${formatMoney(toReject.amountPaise)} repayment didn’t reach you. Balances won’t change.`}
          </p>
          <p className="text-sm muted">
            This can’t be changed later. If the money does arrive afterwards, it can be recorded again as a new repayment.
          </p>
          <TextField label="Note for them (optional)" maxLength={280} placeholder="Not in my account yet" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="actions">
            <Button variant="secondary" onClick={() => setToReject(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" loading={busyId !== null && toReject !== null && busyId === toReject.id}>
              Not received
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={toConfirm !== null}
        title="Confirm you received it?"
        message={
          toConfirm &&
          `${toConfirm.fromUser.name} paid you ${formatMoney(toConfirm.amountPaise)}${methodPhrase(toConfirm)} on ${formatDate(toConfirm.settledOn)}. Balances will update straight away, and this can’t be undone.`
        }
        confirmLabel="Yes, I received it"
        loading={toConfirm !== null && busyId === toConfirm.id}
        error={toConfirm ? actionError : null}
        onClose={() => {
          setToConfirm(null);
          setActionError(null);
        }}
        onConfirm={confirm}
      />

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete repayment?"
        message={
          toDelete &&
          (toDelete.status === 'CONFIRMED'
            ? `${toDelete.toUser.name} confirmed receiving ${formatMoney(toDelete.amountPaise)} from you. Deleting it means you will owe this amount again.`
            : `${toDelete.fromUser.name} → ${toDelete.toUser.name}, ${formatMoney(toDelete.amountPaise)}. It hasn’t been counted in balances, so nothing else changes.`)
        }
        confirmLabel="Delete"
        danger
        loading={deleting}
        error={deleteError}
        onClose={() => {
          setToDelete(null);
          setDeleteError(null);
        }}
        onConfirm={async () => {
          if (!toDelete) return;
          setDeleting(true);
          try {
            await api(`/groups/${group.id}/settlements/${toDelete.id}`, { method: 'DELETE' });
            setToDelete(null);
            onChanged();
          } catch (err) {
            setDeleteError(errorMessage(err));
          } finally {
            setDeleting(false);
          }
        }}
      />
    </>
  );
}
