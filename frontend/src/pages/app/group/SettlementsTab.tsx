import { useState } from 'react';
import { Button, ConfirmDialog, EmptyState, ErrorState, Money, PaginationControls, Spinner } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { formatDate, formatMoney as formatAmount } from '../../../lib/format';
import type { GroupDetail, Pagination, Settlement } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';

export function SettlementsTab({ group, refreshKey, onChanged }: { group: GroupDetail; refreshKey: number; onChanged: () => void }) {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<{ settlements: Settlement[]; pagination: Pagination }>(
    `/groups/${group.id}/settlements?page=${page}&r=${refreshKey}`,
  );
  const formatMoney = (minor: number) => formatAmount(minor, { currency: group.currency });
  const [toDelete, setToDelete] = useState<Settlement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  if (loading && !data) return <Spinner label="Loading repayments…" />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;

  if (data.settlements.length === 0) {
    return <EmptyState title="No repayments yet" description="When someone pays back what they owe, record it here so balances stay accurate." />;
  }

  return (
    <>
      <ul className="panel-list">
        {data.settlements.map((s) => (
          <li key={s.id} className="list-item">
            <span className="min-w-0 text-sm">
              <span className="block">
                <strong>{s.fromUser.name}</strong> paid <strong>{s.toUser.name}</strong>
              </span>
              <span className="caption">
                {formatDate(s.settledOn)} · recorded by {s.createdBy.name}
                {s.note && ` · ${s.note}`}
              </span>
            </span>
            <span className="row">
              <Money paise={s.amountPaise} />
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
      <ConfirmDialog
        open={toDelete !== null}
        title="Delete repayment?"
        message={toDelete && `${toDelete.fromUser.name} → ${toDelete.toUser.name}, ${formatMoney(toDelete.amountPaise)}. Balances will be recalculated.`}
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
