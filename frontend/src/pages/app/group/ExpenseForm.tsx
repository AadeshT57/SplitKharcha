import { RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Button, Field, Input, Select, TextField, Textarea } from '../../../components/ui';
import { toast } from '../../../lib/toast';
import { ApiError, api, errorMessage, newIdempotencyKey } from '../../../lib/api';
import {
  CURRENCY_CODES,
  amountToInput,
  convertMinor,
  formatDate,
  formatMoney,
  formatPercent,
  parseAmount,
  parsePercentToBasisPoints,
  titleCase,
  todayIso,
} from '../../../lib/format';
import { clearExpenseDraft, readExpenseDraft, writeExpenseDraft } from '../../../lib/localPrefs';
import { EXPENSE_CATEGORIES, type Expense, type GroupDetail, type SplitType } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';

type Person = { id: string; name: string };
type ItemDraft = { key: string; name: string; amount: string; participantIds: Set<string> };

const SPLIT_LABELS: Record<SplitType, string> = {
  EQUAL: 'Equally',
  EXACT: 'Exact amounts',
  PERCENTAGE: 'Percentages',
  SHARES: 'Shares',
  ITEMIZED: 'Itemised bill',
};
/** Foreign-currency totals are converted, so only splits that scale with the total are allowed. */
const PROPORTIONAL: ReadonlySet<SplitType> = new Set(['EQUAL', 'PERCENTAGE', 'SHARES']);

let itemCounter = 0;
const newItem = (participantIds: string[] = []): ItemDraft => ({ key: `item-${(itemCounter += 1)}`, name: '', amount: '', participantIds: new Set(participantIds) });

export function ExpenseForm({
  group,
  expense,
  currentUserId,
  onSaved,
  onCancel,
}: {
  group: GroupDetail;
  expense?: Expense;
  currentUserId: string;
  onSaved: (expense: Expense | null) => void;
  onCancel: () => void;
}) {
  const currency = group.currency;
  const money = (minor: number) => formatMoney(minor, { currency });

  // People already on an existing expense stay selectable even if they have left the group.
  const people: Person[] = useMemo(() => {
    const map = new Map<string, Person>(group.members.map((m) => [m.id, { id: m.id, name: m.name }]));
    if (expense) {
      map.set(expense.paidBy.id, expense.paidBy);
      for (const s of expense.splits) if (!map.has(s.userId)) map.set(s.userId, { id: s.userId, name: `${s.name} (former member)` });
    }
    return [...map.values()];
  }, [group.members, expense]);
  const memberIds = group.members.map((m) => m.id);
  const savedDraft = expense ? null : readExpenseDraft(group.id);
  const recent = useApi<{ expenses: Expense[] }>(expense ? null : `/groups/${group.id}/expenses?pageSize=1&sort=date_desc`);

  const [idempotencyKey] = useState(newIdempotencyKey);
  const [description, setDescription] = useState(expense?.description ?? savedDraft?.description ?? '');
  const [amount, setAmount] = useState(expense && !expense.foreign ? amountToInput(expense.amountPaise, currency) : (savedDraft?.amount ?? ''));
  const [expenseDate, setExpenseDate] = useState(expense?.expenseDate ?? savedDraft?.expenseDate ?? todayIso());
  const [category, setCategory] = useState(expense?.category ?? savedDraft?.category ?? 'OTHER');
  const [paidById, setPaidById] = useState(expense?.paidBy.id ?? savedDraft?.paidById ?? currentUserId);
  const [more, setMore] = useState(Boolean(expense));
  const [notes, setNotes] = useState(expense?.notes ?? '');
  const [splitType, setSplitType] = useState<SplitType>(expense?.splitType ?? 'EQUAL');

  const [isForeign, setIsForeign] = useState(Boolean(expense?.foreign));
  const [foreignCurrency, setForeignCurrency] = useState(expense?.foreign?.currency ?? (currency === 'USD' ? 'EUR' : 'USD'));
  const [foreignAmount, setForeignAmount] = useState(expense?.foreign ? amountToInput(expense.foreign.amountMinor, expense.foreign.currency) : '');
  const [rate, setRate] = useState(expense?.foreign?.rate ?? '');
  const [rateStatus, setRateStatus] = useState<{ tone: 'live' | 'error' | 'loading'; text: string } | null>(null);
  // Once someone types a rate (or edits a saved one), live rates only fill it on request.
  const rateTyped = useRef(Boolean(expense?.foreign));
  const rateRequest = useRef(0);

  async function fetchLiveRate(from: string) {
    const requestId = (rateRequest.current += 1);
    setRateStatus({ tone: 'loading', text: 'Fetching today’s rate…' });
    try {
      const res = await api<{ rate: string; asOf: string; source: string }>(`/fx/rate?from=${from}&to=${currency}`);
      if (requestId !== rateRequest.current) return;
      setRate(res.rate);
      rateTyped.current = false;
      setRateStatus({ tone: 'live', text: `Live rate from ${res.source}, updated ${formatDate(res.asOf)}. You can change it.` });
    } catch (err) {
      if (requestId !== rateRequest.current) return;
      setRateStatus({ tone: 'error', text: errorMessage(err) });
    }
  }

  const [participants, setParticipants] = useState<Set<string>>(
    () => new Set(expense?.splitType === 'EQUAL' ? expense.splits.map((s) => s.userId) : memberIds),
  );
  const [exact, setExact] = useState<Record<string, string>>(() =>
    expense?.splitType === 'EXACT' ? Object.fromEntries(expense.splits.map((s) => [s.userId, amountToInput(s.sharePaise, currency)])) : {},
  );
  const [percent, setPercent] = useState<Record<string, string>>(() =>
    expense?.splitType === 'PERCENTAGE' ? Object.fromEntries(expense.splits.map((s) => [s.userId, String((s.basisPoints ?? 0) / 100)])) : {},
  );
  const [shares, setShares] = useState<Record<string, string>>(() =>
    expense?.splitType === 'SHARES'
      ? Object.fromEntries(expense.splits.map((s) => [s.userId, String(s.shares ?? 1)]))
      : Object.fromEntries(memberIds.map((id) => [id, '1'])),
  );
  const [items, setItems] = useState<ItemDraft[]>(() =>
    expense?.items
      ? expense.items.map((i) => ({ ...newItem(i.participantIds), name: i.name, amount: amountToInput(i.amountPaise, currency) }))
      : [newItem(memberIds)],
  );
  const [taxTip, setTaxTip] = useState(expense?.taxTipPaise ? amountToInput(expense.taxTipPaise, currency) : '');

  useEffect(() => {
    if (expense) return;
    writeExpenseDraft(group.id, { description, amount, expenseDate, paidById, category });
  }, [expense, group.id, description, amount, expenseDate, paidById, category]);

  function applyLast() {
    const last = recent.data?.expenses[0];
    if (!last) return;
    setDescription(last.description);
    setAmount(last.foreign ? '' : amountToInput(last.amountPaise, currency));
    setCategory(last.category ?? 'OTHER');
    setPaidById(last.paidBy.id);
    setSplitType(last.splitType);
    if (last.splitType !== 'EQUAL' || last.foreign) setMore(true);
    toast.success('Filled from your last expense. Check the amount and date.');
  }

  const [repeat, setRepeat] = useState(false);
  const [frequency, setFrequency] = useState<'WEEKLY' | 'MONTHLY'>('MONTHLY');
  const [endDate, setEndDate] = useState('');

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const parseOptional = (raw: string | undefined) => {
    const v = raw?.trim();
    if (!v) return 0;
    return /^0+(\.0+)?$/.test(v) ? 0 : parseAmount(v, currency);
  };
  const itemsSum = items.reduce((acc, i) => acc + (parseAmount(i.amount, currency) ?? 0), 0);
  const taxTipMinor = parseOptional(taxTip);
  const foreignMinor = isForeign ? parseAmount(foreignAmount, foreignCurrency) : null;
  const converted = isForeign && foreignMinor !== null ? convertMinor(foreignMinor, foreignCurrency, currency, rate) : null;

  const totalMinor =
    splitType === 'ITEMIZED' ? (itemsSum > 0 && taxTipMinor !== null ? itemsSum + taxTipMinor : null) : isForeign ? converted : parseAmount(amount, currency);

  const exactSum = people.reduce((acc, p) => acc + (parseOptional(exact[p.id]) ?? 0), 0);
  const percentSum = people.reduce((acc, p) => acc + (percent[p.id] ? (parsePercentToBasisPoints(percent[p.id]!) ?? 0) : 0), 0);
  const shareCounts = people.map((p) => ({ id: p.id, n: Number(shares[p.id] ?? 0) })).filter((s) => Number.isInteger(s.n) && s.n > 0);
  const shareTotal = shareCounts.reduce((a, s) => a + s.n, 0);

  const availableSplits = (Object.keys(SPLIT_LABELS) as SplitType[]).filter((t) => (!isForeign || PROPORTIONAL.has(t)) && (!repeat || t !== 'ITEMIZED'));
  const canRepeat = !expense && !isForeign && splitType !== 'ITEMIZED';

  function buildSplit(): { split: unknown; error?: string } {
    switch (splitType) {
      case 'EQUAL': {
        const ids = people.filter((p) => participants.has(p.id)).map((p) => p.id);
        if (ids.length === 0) return { split: null, error: 'Choose at least one person to split with.' };
        return { split: { type: 'EQUAL', participantIds: ids } };
      }
      case 'EXACT': {
        const list: Array<{ userId: string; amountPaise: number }> = [];
        for (const p of people) {
          const value = parseOptional(exact[p.id]);
          if (value === null) return { split: null, error: `Enter a valid amount for ${p.name}.` };
          if (value > 0) list.push({ userId: p.id, amountPaise: value });
        }
        if (list.length === 0) return { split: null, error: 'Enter at least one share.' };
        if (totalMinor !== null && exactSum !== totalMinor) return { split: null, error: 'Shares must add up to the total amount.' };
        return { split: { type: 'EXACT', shares: list } };
      }
      case 'PERCENTAGE': {
        const list: Array<{ userId: string; basisPoints: number }> = [];
        for (const p of people) {
          const raw = percent[p.id]?.trim();
          if (!raw) continue;
          const bp = parsePercentToBasisPoints(raw);
          if (bp === null) return { split: null, error: `Enter a valid percentage for ${p.name} (up to 2 decimals).` };
          if (bp > 0) list.push({ userId: p.id, basisPoints: bp });
        }
        if (list.length === 0) return { split: null, error: 'Enter at least one percentage.' };
        if (percentSum !== 10000) return { split: null, error: 'Percentages must add up to exactly 100%.' };
        return { split: { type: 'PERCENTAGE', shares: list } };
      }
      case 'SHARES': {
        for (const p of people) {
          const raw = shares[p.id]?.trim();
          if (raw && !/^\d{1,4}$/.test(raw)) return { split: null, error: `Shares for ${p.name} must be a whole number.` };
        }
        if (shareCounts.length === 0) return { split: null, error: 'Give at least one person a share.' };
        return { split: { type: 'SHARES', shares: shareCounts.map((s) => ({ userId: s.id, shares: s.n })) } };
      }
      case 'ITEMIZED': {
        const list = [];
        for (const [i, item] of items.entries()) {
          const value = parseAmount(item.amount, currency);
          const name = item.name.trim() || `Item ${i + 1}`;
          if (value === null) return { split: null, error: `Enter a valid amount for ${name}.` };
          if (item.participantIds.size === 0) return { split: null, error: `Choose who shared ${name}.` };
          list.push({ name, amountPaise: value, participantIds: people.filter((p) => item.participantIds.has(p.id)).map((p) => p.id) });
        }
        if (taxTipMinor === null) return { split: null, error: 'Enter a valid tax and tip amount.' };
        return { split: { type: 'ITEMIZED', items: list, taxTipPaise: taxTipMinor } };
      }
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!description.trim()) errs['description'] = 'Describe the expense';
    if (splitType !== 'ITEMIZED') {
      if (isForeign) {
        if (foreignMinor === null) errs['foreignAmount'] = 'Enter the amount you paid';
        else if (converted === null) errs['rate'] = 'Enter the exchange rate, e.g. 83.25';
      } else if (totalMinor === null) {
        errs['amount'] = 'Enter an amount like 1250 or 1250.50';
      }
    }
    if (!expenseDate) errs['expenseDate'] = 'Choose a date';
    if (!repeat && expenseDate > todayIso()) errs['expenseDate'] = 'The date cannot be in the future';
    if (repeat && endDate && endDate < expenseDate) errs['endDate'] = 'End date must be after the first date';
    setErrors(errs);
    const { split, error } = buildSplit();
    if (error) toast.error(error);
    if (Object.keys(errs).length > 0 || error) return;

    setSubmitting(true);
    try {
      const base = { description, paidById, category, notes: notes || undefined, split };
      if (repeat && canRepeat) {
        await api(`/groups/${group.id}/recurring`, {
          method: 'POST',
          body: { ...base, amountPaise: totalMinor, frequency, startDate: expenseDate, endDate: endDate || undefined },
        });
        clearExpenseDraft(group.id);
        onSaved(null);
        return;
      }
      const body = {
        ...base,
        expenseDate,
        amountPaise: splitType === 'ITEMIZED' || isForeign ? undefined : totalMinor,
        foreign: isForeign ? { currency: foreignCurrency, amountMinor: foreignMinor, rate: rate.trim() } : undefined,
      };
      const res = expense
        ? await api<{ expense: Expense }>(`/groups/${group.id}/expenses/${expense.id}`, { method: 'PUT', body })
        : await api<{ expense: Expense }>(`/groups/${group.id}/expenses`, { method: 'POST', body, idempotencyKey });
      clearExpenseDraft(group.id);
      onSaved(res.expense);
    } catch (err) {
      if (err instanceof ApiError) {
        const fields = err.fieldErrors();
        setErrors({
          description: fields['description'] ?? '',
          amount: fields['amountPaise'] ?? '',
          expenseDate: fields['expenseDate'] ?? fields['startDate'] ?? '',
          rate: fields['foreign.rate'] ?? '',
          endDate: fields['endDate'] ?? '',
        });
        toast.error(err.code === 'VALIDATION_ERROR' ? 'Please check the highlighted fields.' : err.message);
      } else {
        toast.error('Could not save the expense. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function chooseSplit(t: SplitType) {
    setSplitType(t);
    if (t === 'ITEMIZED') setRepeat(false);
  }

  function toggleForeign(on: boolean) {
    setIsForeign(on);
    if (on) {
      setRepeat(false);
      if (!PROPORTIONAL.has(splitType)) setSplitType('EQUAL');
      if (!rateTyped.current) void fetchLiveRate(foreignCurrency);
    }
  }

  function chooseForeignCurrency(code: string) {
    setForeignCurrency(code);
    if (!rateTyped.current) void fetchLiveRate(code);
    else setRateStatus(null);
  }

  const togglePerson = (set: Set<string>, id: string, on: boolean) => {
    const next = new Set(set);
    if (on) next.add(id);
    else next.delete(id);
    return next;
  };

  return (
    <form onSubmit={onSubmit} className="stack" noValidate>
      <TextField label="Description" maxLength={140} value={description} onChange={(e) => setDescription(e.target.value)} error={errors['description'] || undefined} autoFocus />

      <div className="grid-2">
        {splitType === 'ITEMIZED' ? (
          <Field label={`Total (${currency})`} hint="Worked out from the items below">
            {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} readOnly value={totalMinor !== null ? amountToInput(totalMinor, currency) : ''} placeholder="—" />}
          </Field>
        ) : isForeign ? (
          <Field label={`Total in ${currency}`} hint={rate ? `1 ${foreignCurrency} = ${rate} ${currency}` : 'Enter the amount and rate below'}>
            {({ id, describedBy }) => <Input id={id} aria-describedby={describedBy} readOnly value={converted !== null ? money(converted) : ''} placeholder="—" />}
          </Field>
        ) : (
          <TextField label={`Amount (${currency})`} inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} error={errors['amount'] || undefined} />
        )}
        <TextField
          label={repeat ? 'First date' : 'Date'}
          type="date"
          value={expenseDate}
          {...(repeat ? {} : { max: todayIso() })}
          onChange={(e) => setExpenseDate(e.target.value)}
          error={errors['expenseDate'] || undefined}
        />
      </div>

      {more && splitType !== 'ITEMIZED' && (
        <label className="row">
          <input type="checkbox" className="checkbox" checked={isForeign} onChange={(e) => toggleForeign(e.target.checked)} />
          Paid in another currency
        </label>
      )}
      {more && isForeign && splitType !== 'ITEMIZED' && (
        <div className="grid-3">
          <Field label="Currency">
            {({ id }) => (
              <Select id={id} value={foreignCurrency} onChange={(e) => chooseForeignCurrency(e.target.value)}>
                {CURRENCY_CODES.filter((c) => c !== currency).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <TextField label="Amount paid" inputMode="decimal" value={foreignAmount} onChange={(e) => setForeignAmount(e.target.value)} error={errors['foreignAmount'] || undefined} />
          <TextField
            label={`Rate (${currency} per ${foreignCurrency})`}
            inputMode="decimal"
            placeholder="83.25"
            value={rate}
            onChange={(e) => {
              rateTyped.current = true;
              setRate(e.target.value);
              setRateStatus(null);
            }}
            error={errors['rate'] || undefined}
          />
        </div>
      )}
      {more && isForeign && splitType !== 'ITEMIZED' && (
        <div className="rate-live">
          <Button variant="ghost" onClick={() => void fetchLiveRate(foreignCurrency)} loading={rateStatus?.tone === 'loading'}>
            {rateStatus?.tone !== 'loading' && <RefreshCw size={16} aria-hidden="true" />}
            Use today’s rate
          </Button>
          {rateStatus && rateStatus.tone !== 'loading' && (
            <p role="status" className={rateStatus.tone === 'error' ? 'rate-live__note rate-live__note--error' : 'rate-live__note'}>
              {rateStatus.text}
            </p>
          )}
        </div>
      )}

      <div className="grid-2">
        <Field label="Paid by">
          {({ id }) => (
            <Select id={id} value={paidById} onChange={(e) => setPaidById(e.target.value)}>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === currentUserId ? `${p.name} (you)` : p.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Category">
          {({ id }) => (
            <Select id={id} value={category} onChange={(e) => setCategory(e.target.value)}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {titleCase(c)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>

      <div className="row">
        {!expense && recent.data?.expenses[0] && (
          <Button type="button" variant="ghost" onClick={applyLast}>
            Use the last expense
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={() => setMore((open) => !open)}>
          {more ? 'Fewer options' : 'More options'}
        </Button>
      </div>

      {more ? (
      <>
      <fieldset className="fieldset">
        <legend>Split</legend>
        <div role="radiogroup" aria-label="Split type" className="segmented segmented--wrap">
          {availableSplits.map((t) => (
            <label key={t} className="segmented__option">
              <input type="radio" name="splitType" value={t} checked={splitType === t} onChange={() => chooseSplit(t)} className="sr-only" />
              {SPLIT_LABELS[t]}
            </label>
          ))}
        </div>

        {splitType === 'EQUAL' && (
          <div>
            {people.map((p) => (
              <label key={p.id} className="split-row">
                <span className="row">
                  <input type="checkbox" className="checkbox" checked={participants.has(p.id)} onChange={(e) => setParticipants((prev) => togglePerson(prev, p.id, e.target.checked))} />
                  {p.name}
                </span>
                {participants.has(p.id) && totalMinor !== null && <span className="muted num">≈ {money(Math.floor(totalMinor / participants.size))}</span>}
              </label>
            ))}
          </div>
        )}

        {splitType === 'EXACT' && (
          <div>
            {people.map((p) => (
              <label key={p.id} className="split-row">
                <span>{p.name}</span>
                <Input className="control--amount" inputMode="decimal" placeholder="0.00" aria-label={`Amount for ${p.name}`} value={exact[p.id] ?? ''} onChange={(e) => setExact((s) => ({ ...s, [p.id]: e.target.value }))} />
              </label>
            ))}
            <p className={`split-total ${totalMinor !== null && exactSum === totalMinor ? 'text-positive' : 'text-negative'}`} aria-live="polite">
              {totalMinor === null
                ? `Allocated ${money(exactSum)}`
                : exactSum === totalMinor
                  ? 'Fully allocated ✓'
                  : `${money(Math.abs(totalMinor - exactSum))} ${exactSum < totalMinor ? 'left to allocate' : 'over the total'}`}
            </p>
          </div>
        )}

        {splitType === 'PERCENTAGE' && (
          <div>
            {people.map((p) => (
              <label key={p.id} className="split-row">
                <span>{p.name}</span>
                <span className="row">
                  <Input className="control--percent" inputMode="decimal" placeholder="0" aria-label={`Percentage for ${p.name}`} value={percent[p.id] ?? ''} onChange={(e) => setPercent((s) => ({ ...s, [p.id]: e.target.value }))} />
                  <span aria-hidden="true">%</span>
                </span>
              </label>
            ))}
            <p className={`split-total ${percentSum === 10000 ? 'text-positive' : 'text-negative'}`} aria-live="polite">
              {percentSum === 10000 ? '100% allocated ✓' : `${formatPercent(percentSum)} of 100% allocated`}
            </p>
          </div>
        )}

        {splitType === 'SHARES' && (
          <div>
            <p className="muted small">Give each person a number of shares, e.g. 2 for a couple and 1 for everyone else. Use 0 to leave someone out.</p>
            {people.map((p) => {
              const n = Number(shares[p.id] ?? 0);
              return (
                <label key={p.id} className="split-row">
                  <span>{p.name}</span>
                  <span className="row">
                    {totalMinor !== null && shareTotal > 0 && n > 0 && <span className="muted num">≈ {money(Math.floor((totalMinor * n) / shareTotal))}</span>}
                    <Input className="control--percent" inputMode="numeric" aria-label={`Shares for ${p.name}`} value={shares[p.id] ?? ''} onChange={(e) => setShares((s) => ({ ...s, [p.id]: e.target.value }))} />
                  </span>
                </label>
              );
            })}
            <p className="split-total muted" aria-live="polite">
              {shareTotal} share{shareTotal === 1 ? '' : 's'} in total
            </p>
          </div>
        )}

        {splitType === 'ITEMIZED' && (
          <div className="stack">
            {items.map((item, index) => (
              <div key={item.key} className="item-card">
                <div className="item-card__row">
                  <Input aria-label={`Item ${index + 1} name`} placeholder={`Item ${index + 1}`} maxLength={80} value={item.name} onChange={(e) => setItems((list) => list.map((x) => (x.key === item.key ? { ...x, name: e.target.value } : x)))} />
                  <Input className="control--amount" inputMode="decimal" placeholder="0.00" aria-label={`Item ${index + 1} amount`} value={item.amount} onChange={(e) => setItems((list) => list.map((x) => (x.key === item.key ? { ...x, amount: e.target.value } : x)))} />
                  {items.length > 1 && (
                    <Button variant="ghost" aria-label={`Remove item ${index + 1}`} onClick={() => setItems((list) => list.filter((x) => x.key !== item.key))}>
                      ✕
                    </Button>
                  )}
                </div>
                <div className="chips" role="group" aria-label={`Who shared item ${index + 1}`}>
                  {people.map((p) => (
                    <label key={p.id} className="chip">
                      <input
                        type="checkbox"
                        checked={item.participantIds.has(p.id)}
                        onChange={(e) => setItems((list) => list.map((x) => (x.key === item.key ? { ...x, participantIds: togglePerson(x.participantIds, p.id, e.target.checked) } : x)))}
                      />
                      {p.name}
                    </label>
                  ))}
                </div>
              </div>
            ))}
            <div className="row-between">
              <Button variant="secondary" onClick={() => setItems((list) => [...list, newItem(memberIds)])} disabled={items.length >= 100}>
                Add item
              </Button>
              <label className="row">
                <span className="muted">Tax + tip</span>
                <Input className="control--amount" inputMode="decimal" placeholder="0.00" aria-label="Tax and tip" value={taxTip} onChange={(e) => setTaxTip(e.target.value)} />
              </label>
            </div>
            <p className="muted small">Each item is split equally between the people who had it. Tax and tip are shared in proportion to what each person ordered.</p>
          </div>
        )}
      </fieldset>

      {canRepeat && (
        <fieldset className="fieldset">
          <legend>Repeat</legend>
          <label className="row">
            <input type="checkbox" className="checkbox" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />
            Repeat this expense automatically (rent, subscriptions…)
          </label>
          {repeat && (
            <div className="grid-2">
              <Field label="How often">
                {({ id }) => (
                  <Select id={id} value={frequency} onChange={(e) => setFrequency(e.target.value as 'WEEKLY' | 'MONTHLY')}>
                    <option value="WEEKLY">Every week</option>
                    <option value="MONTHLY">Every month</option>
                  </Select>
                )}
              </Field>
              <TextField label="End date (optional)" type="date" value={endDate} min={expenseDate} onChange={(e) => setEndDate(e.target.value)} error={errors['endDate'] || undefined} />
            </div>
          )}
        </fieldset>
      )}

      <Field label="Notes (optional)">{({ id }) => <Textarea id={id} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} />}</Field>
      </>
      ) : null}

      <div className="actions">
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={submitting}>
          {expense ? 'Save changes' : repeat ? 'Start repeating' : 'Add expense'}
        </Button>
      </div>
    </form>
  );
}
