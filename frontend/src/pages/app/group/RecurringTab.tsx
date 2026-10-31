import { useState } from 'react';
import { Alert, Badge, Button, ConfirmDialog, EmptyState, ErrorState, Money, Spinner } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { formatDate } from '../../../lib/format';
import type { GroupDetail, RecurringSeries } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';

export function RecurringTab({ group, refreshKey, onChanged, onAdd }: { group: GroupDetail; refreshKey: number; onChanged: () => void; onAdd?: () => void }) {
  const { data, error, loading, reload } = useApi<{ recurring: RecurringSeries[] }>(`/groups/${group.id}/recurring?r=${refreshKey}`);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<RecurringSeries | null>(null);

  if (loading && !data) return <Spinner label="Loading repeating expenses…" />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;

  async function setActive(series: RecurringSeries, active: boolean) {
    setBusy(series.id);
    setActionError(null);
    try {
      await api(`/groups/${group.id}/recurring/${series.id}`, { method: 'PATCH', body: { active } });
      reload();
      onChanged();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  if (data.recurring.length === 0) {
    return (
      <EmptyState
        title="No repeating expenses"
        description="Rent, subscriptions and other regular bills can be added automatically every week or month. Tick “Repeat” when adding an expense."
        {...(onAdd ? { action: <Button onClick={onAdd}>Add a repeating expense</Button> } : {})}
      />
    );
  }

  return (
    <div className="stack">
      {actionError && <Alert>{actionError}</Alert>}
      <ul className="panel-list">
        {data.recurring.map((r) => (
          <li key={r.id} className="list-item">
            <span className="min-w-0">
              <span className="item-title break-words">{r.description}</span>
              <span className="item-meta">
                <span>{r.frequency === 'WEEKLY' ? 'Every week' : 'Every month'}</span>
                <span>· {r.paidBy.name} pays</span>
                {r.active ? <Badge tone="positive">Next {formatDate(r.nextRunOn)}</Badge> : <Badge>Paused</Badge>}
                {r.endDate && <span>· until {formatDate(r.endDate)}</span>}
                <span>· {r.generatedCount} added so far</span>
              </span>
              {!r.active && r.pauseReason && <span className="caption">{r.pauseReason}</span>}
            </span>
            <span className="row">
              <Money paise={r.amountPaise} />
              {r.canManage && (
                <>
                  <Button variant="secondary" loading={busy === r.id} onClick={() => void setActive(r, !r.active)}>
                    {r.active ? 'Pause' : 'Resume'}
                  </Button>
                  <Button variant="ghost" onClick={() => setToDelete(r)}>
                    Stop
                  </Button>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={toDelete !== null}
        title="Stop this repeating expense?"
        message="No new expenses will be added. Expenses already created stay in the group."
        confirmLabel="Stop repeating"
        danger
        loading={busy !== null}
        error={actionError}
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return;
          setBusy(toDelete.id);
          try {
            await api(`/groups/${group.id}/recurring/${toDelete.id}`, { method: 'DELETE' });
            setToDelete(null);
            reload();
          } catch (err) {
            setActionError(errorMessage(err));
          } finally {
            setBusy(null);
          }
        }}
      />
    </div>
  );
}
