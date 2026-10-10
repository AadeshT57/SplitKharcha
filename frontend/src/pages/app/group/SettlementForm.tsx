import { useState, type FormEvent } from 'react';
import { Alert, Button, Field, Select, TextField } from '../../../components/ui';
import { ApiError, api, newIdempotencyKey } from '../../../lib/api';
import { amountToInput, parseAmount, todayIso } from '../../../lib/format';
import type { GroupDetail } from '../../../lib/types';

export type SettlementPrefill = { fromUserId: string; toUserId: string; amountPaise: number };

export function SettlementForm({
  group,
  currentUserId,
  prefill,
  onSaved,
  onCancel,
}: {
  group: GroupDetail;
  currentUserId: string;
  prefill?: SettlementPrefill | null;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const isOwner = group.myRole === 'OWNER';
  const other = group.members.find((m) => m.id !== currentUserId);
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [fromUserId, setFrom] = useState(prefill?.fromUserId ?? currentUserId);
  const [toUserId, setTo] = useState(prefill?.toUserId ?? other?.id ?? '');
  const [amount, setAmount] = useState(prefill ? amountToInput(prefill.amountPaise, group.currency) : '');
  const [settledOn, setSettledOn] = useState(todayIso());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const amountPaise = parseAmount(amount, group.currency);
    if (amountPaise === null) return setError('Enter an amount like 500 or 499.50.');
    if (fromUserId === toUserId) return setError('Payer and recipient must be different people.');
    if (!isOwner && fromUserId !== currentUserId && toUserId !== currentUserId) {
      return setError('You can only record repayments you made or received.');
    }
    setSubmitting(true);
    try {
      await api(`/groups/${group.id}/settlements`, {
        method: 'POST',
        body: { fromUserId, toUserId, amountPaise, settledOn, note: note || undefined },
        idempotencyKey,
      });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not record the repayment.');
    } finally {
      setSubmitting(false);
    }
  }

  const options = group.members.map((m) => (
    <option key={m.id} value={m.id}>
      {m.id === currentUserId ? `${m.name} (you)` : m.name}
    </option>
  ));

  return (
    <form onSubmit={onSubmit} className="stack" noValidate>
      <Alert tone="info">This records a repayment made outside SpendCircle (cash, UPI, bank transfer). No money is moved.</Alert>
      {error && <Alert>{error}</Alert>}
      <div className="grid-2">
        <Field label="Paid by">
          {({ id }) => (
            <Select id={id} value={fromUserId} onChange={(e) => setFrom(e.target.value)}>
              {options}
            </Select>
          )}
        </Field>
        <Field label="Paid to">
          {({ id }) => (
            <Select id={id} value={toUserId} onChange={(e) => setTo(e.target.value)}>
              {options}
            </Select>
          )}
        </Field>
      </div>
      <div className="grid-2">
        <TextField label={`Amount (${group.currency})`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <TextField label="Date" type="date" max={todayIso()} value={settledOn} onChange={(e) => setSettledOn(e.target.value)} />
      </div>
      <TextField label="Note (optional)" maxLength={280} placeholder="UPI, cash…" value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="actions">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={submitting}>
          Record repayment
        </Button>
      </div>
    </form>
  );
}
