import { useState, type FormEvent } from 'react';
import { Alert, Button, Field, Select, TextField } from '../../../components/ui';
import { ApiError, api, newIdempotencyKey } from '../../../lib/api';
import { toast } from '../../../lib/toast';
import { amountToInput, formatMoney, parseAmount, todayIso } from '../../../lib/format';
import type { GroupDetail, PaymentMethod, RepaymentWarning } from '../../../lib/types';

export type SettlementPrefill = { fromUserId: string; toUserId: string; amountPaise: number; method?: PaymentMethod; expenseId?: string };

const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank transfer',
  CARD: 'Card',
  OTHER: 'Other',
};

type ReferenceField = { label: string; hint: string; numeric?: boolean; maxLength: number };

/** Cash has no transaction ID, so there is no reference field for it. */
const REFERENCE_FIELDS: Record<Exclude<PaymentMethod, 'CASH'>, ReferenceField> = {
  UPI: {
    label: 'UPI transaction ID (optional)',
    hint: 'The 12-digit UTR from your UPI app helps the recipient find the payment.',
    numeric: true,
    maxLength: 12,
  },
  BANK_TRANSFER: { label: 'Bank reference (optional)', hint: 'The IMPS, NEFT or RTGS reference from your bank.', maxLength: 35 },
  CARD: { label: 'Card transaction reference (optional)', hint: 'Shown on the payment receipt or card statement.', maxLength: 35 },
  OTHER: { label: 'Reference (optional)', hint: 'Any ID that helps the recipient find the payment.', maxLength: 35 },
};

const NOTE_PLACEHOLDERS: Record<PaymentMethod, string> = {
  CASH: 'Where or when you handed it over',
  UPI: 'Anything the recipient should know',
  BANK_TRANSFER: 'Anything the recipient should know',
  CARD: 'Anything the recipient should know',
  OTHER: 'How you paid',
};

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
  const [method, setMethod] = useState<PaymentMethod | ''>(prefill?.method ?? '');
  const [note, setNote] = useState('');
  const [reference, setReference] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  // Server warnings for the exact values shown; editing anything clears them so they are re-checked.
  const [warnings, setWarnings] = useState<RepaymentWarning[] | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const needsConfirmation = toUserId !== currentUserId;
  const nameOf = (id: string) => group.members.find((m) => m.id === id)?.name ?? 'someone';
  const firstName = (id: string) => (id === currentUserId ? 'you' : nameOf(id).split(' ')[0]);
  const referenceField = method && method !== 'CASH' ? REFERENCE_FIELDS[method] : null;

  function edit<T>(setter: (value: T) => void) {
    return (value: T) => {
      setter(value);
      setWarnings(null);
    };
  }

  function changeMethod(next: PaymentMethod | '') {
    setMethod(next);
    setReference('');
    setWarnings(null);
    setFieldErrors({});
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFieldErrors({});
    const amountPaise = parseAmount(amount, group.currency);
    if (amountPaise === null) return setFieldErrors({ amountPaise: 'Enter an amount like 500 or 499.50.' });
    if (fromUserId === toUserId) {
      toast.error('Payer and recipient must be different people.');
      return;
    }
    if (!isOwner && fromUserId !== currentUserId && toUserId !== currentUserId) {
      toast.error('You can only record payments you made or received.');
      return;
    }
    if (!method) return setFieldErrors({ method: 'Choose how it was paid.' });
    if (method === 'UPI' && reference && !/^\d{12}$/.test(reference)) {
      return setFieldErrors({ reference: 'A UPI transaction ID (UTR) is exactly 12 digits.' });
    }
    setSubmitting(true);
    try {
      await api(`/groups/${group.id}/settlements`, {
        method: 'POST',
        body: {
          fromUserId,
          toUserId,
          amountPaise,
          settledOn,
          method,
          note: note || undefined,
          reference: referenceField ? reference.trim() || undefined : undefined,
          acknowledgeWarnings: warnings !== null,
          ...(prefill?.expenseId ? { expenseId: prefill.expenseId } : {}),
        },
        idempotencyKey,
      });
      onSaved();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'REPAYMENT_NEEDS_REVIEW') {
        setWarnings((err.details as { warnings: RepaymentWarning[] }).warnings);
      } else if (err instanceof ApiError && err.code === 'VALIDATION_ERROR') {
        setFieldErrors(err.fieldErrors());
        if (Object.keys(err.fieldErrors()).length === 0) toast.error(err.message);
      } else {
        toast.error(err instanceof ApiError ? err.message : 'Could not record the payment.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function warningText(w: RepaymentWarning) {
    const amountText = formatMoney(parseAmount(amount, group.currency) ?? 0, { currency: group.currency });
    if (w.code === 'DUPLICATE_PENDING') {
      const who = w.createdByName === nameOf(currentUserId) ? 'You have' : `${w.createdByName} has`;
      return `${who} already recorded ${amountText} from ${firstName(fromUserId)} to ${firstName(toUserId)} that is awaiting confirmation. If it's the same payment, don't record it again.`;
    }
    const payer = firstName(fromUserId);
    const recipient = firstName(toUserId);
    if (w.outstandingPaise === 0) {
      return `${payer === 'you' ? "You don't" : `${payer} doesn't`} owe ${recipient} anything right now, counting payments still awaiting confirmation.`;
    }
    return `${payer === 'you' ? 'You owe' : `${payer} owes`} ${recipient} ${formatMoney(w.outstandingPaise, { currency: group.currency })} right now, counting payments still awaiting confirmation. Recording more means ${recipient} will owe the difference back.`;
  }

  const options = group.members.map((m) => (
    <option key={m.id} value={m.id}>
      {m.id === currentUserId ? `${m.name} (you)` : m.name}
    </option>
  ));

  return (
    <form onSubmit={onSubmit} className="stack" noValidate>
      <Alert tone="info">This records a payment made outside SplitKharcha. No money is moved.</Alert>
      <div className="grid-2">
        <Field label="Paid by">
          {({ id }) => (
            <Select id={id} value={fromUserId} onChange={(e) => edit(setFrom)(e.target.value)}>
              {options}
            </Select>
          )}
        </Field>
        <Field label="Paid to">
          {({ id }) => (
            <Select id={id} value={toUserId} onChange={(e) => edit(setTo)(e.target.value)}>
              {options}
            </Select>
          )}
        </Field>
      </div>
      <div className="grid-2">
        <TextField
          label={`Amount (${group.currency})`}
          inputMode="decimal"
          value={amount}
          error={fieldErrors.amountPaise}
          onChange={(e) => edit(setAmount)(e.target.value)}
        />
        <TextField label="Date" type="date" max={todayIso()} value={settledOn} onChange={(e) => setSettledOn(e.target.value)} />
      </div>
      <div className="grid-2">
        <Field label="Paid with" error={fieldErrors.method}>
          {({ id, describedBy }) => (
            <Select
              id={id}
              aria-describedby={describedBy}
              aria-invalid={fieldErrors.method ? true : undefined}
              value={method}
              onChange={(e) => changeMethod(e.target.value as PaymentMethod | '')}
            >
              <option value="">Choose…</option>
              {(Object.keys(PAYMENT_METHOD_LABELS) as PaymentMethod[]).map((m) => (
                <option key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {referenceField ? (
          <TextField
            label={referenceField.label}
            hint={referenceField.hint}
            error={fieldErrors.reference}
            maxLength={referenceField.maxLength}
            inputMode={referenceField.numeric ? 'numeric' : undefined}
            autoComplete="off"
            spellCheck={false}
            value={reference}
            onChange={(e) =>
              edit(setReference)(e.target.value.replace(referenceField.numeric ? /\D/g : /[^A-Za-z0-9-]/g, ''))
            }
          />
        ) : method === 'CASH' ? (
          <p className="caption">Cash has no transaction ID. A note about when or where you handed it over helps the recipient remember.</p>
        ) : (
          <span />
        )}
      </div>
      <TextField
        label="Note (optional)"
        maxLength={280}
        placeholder={method ? NOTE_PLACEHOLDERS[method] : ''}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
      {needsConfirmation && (
        <p className="caption">
          {nameOf(toUserId)} will be asked to confirm they received it. Balances change once they confirm.
        </p>
      )}
      {warnings && (
        <Alert tone="warning">
          <strong>Check before recording</strong>
          <ul className="warning-list">
            {warnings.map((w) => (
              <li key={w.code}>{warningText(w)}</li>
            ))}
          </ul>
        </Alert>
      )}
      <div className="actions">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant={warnings ? 'danger' : 'primary'} loading={submitting}>
          {warnings ? 'Record anyway' : 'Record payment'}
        </Button>
      </div>
    </form>
  );
}
