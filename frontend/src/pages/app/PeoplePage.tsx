import { Users } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Card, EmptyState, ErrorState, Money, PageHeader, Skeleton, TextField } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { amountToInput, formatMoney, parseAmount, todayIso } from '../../lib/format';
import { toast } from '../../lib/toast';
import { useApi } from '../../lib/useApi';

type Direction = 'you_owe' | 'owes_you';

type Slice = {
  groupId: string;
  groupName: string;
  currency: string;
  amountPaise: number;
  direction: Direction;
  openSince: string | null;
  dueOn: string | null;
};

type Piece = {
  groupId: string;
  groupName: string;
  direction: Direction;
  expenseId: string | null;
  description: string | null;
  expenseDate: string | null;
  amountPaise: number;
};

type Person = {
  userId: string;
  name: string;
  isGuest: boolean;
  upiId: string | null;
  currency: string;
  netPaise: number;
  groups: Slice[];
  pieces: Piece[];
  fronting: { youPaid: number; together: number } | null;
};

function pieceKey(piece: Piece) {
  return `${piece.groupId}:${piece.expenseId ?? ''}:${piece.direction}`;
}

export function PeoplePage() {
  const { data, error, loading, reload } = useApi<{ people: Person[] }>('/people');

  return (
    <>
      <PageHeader icon={Users} title="People" description="One number with each person, across every group you share." />
      {loading && !data && <Skeleton rows={4} label="Loading people" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && data.people.length === 0 && <EmptyState title="Nobody to settle with" description="When a group has an open balance, that person shows up here." />}
      {data && data.people.length > 0 && (
        <ul className="stack">
          {data.people.map((person) => (
            <li key={`${person.userId}-${person.currency}`}>
              <PersonCard person={person} onPaid={reload} />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function PersonCard({ person, onPaid }: { person: Person; onPaid: () => void }) {
  const paying = person.netPaise < 0;
  const receiving = person.netPaise > 0;
  const payable = person.pieces.filter((piece) => piece.direction === (paying ? 'you_owe' : 'owes_you'));
  const [expanded, setExpanded] = useState(false);
  const [chosen, setChosen] = useState<string[]>(() => (receiving ? payable.map(pieceKey) : []));
  const [amount, setAmount] = useState(() => (person.netPaise === 0 ? '' : amountToInput(Math.abs(person.netPaise), person.currency)));
  const [busy, setBusy] = useState(false);
  const shown = expanded ? person.pieces : person.pieces.slice(0, 3);
  const pieceSignature = person.pieces.map(pieceKey).join('|');
  const [signature, setSignature] = useState(pieceSignature);
  if (signature !== pieceSignature) {
    setSignature(pieceSignature);
    setChosen(receiving ? payable.map(pieceKey) : []);
    setAmount(person.netPaise === 0 ? '' : amountToInput(Math.abs(person.netPaise), person.currency));
  }

  async function record(mode: 'oldest' | 'selected') {
    const paise = parseAmount(amount, person.currency);
    if (!paise) {
      toast.error('Enter the amount.');
      return;
    }
    const selected = payable.filter((piece) => chosen.includes(pieceKey(piece)));
    if (mode === 'selected' && selected.length === 0) {
      toast.error('Choose the bills this payment covers.');
      return;
    }
    if (mode === 'selected') {
      const cap = selected.reduce((sum, piece) => sum + piece.amountPaise, 0);
      if (paise > cap) {
        toast.error("That's more than the bills you picked.");
        return;
      }
    }
    setBusy(true);
    try {
      const res = await api<{ recordedPaise: number; unappliedPaise: number; status: 'PENDING' | 'CONFIRMED' }>(
        `/people/${person.userId}/payments`,
        {
          method: 'POST',
          body: {
            currency: person.currency,
            amountPaise: paise,
            settledOn: todayIso(),
            mode,
            bills:
              mode === 'selected'
                ? selected.map((piece) => ({ groupId: piece.groupId, expenseId: piece.expenseId, direction: piece.direction }))
                : undefined,
          },
        },
      );
      if (res.status === 'PENDING') toast.success('Payment recorded. They confirm it in each group.');
      else if (res.unappliedPaise > 0) toast.success(`Payment recorded. ${formatMoney(res.unappliedPaise, { currency: person.currency })} was more than what's open.`);
      else toast.success('Payment recorded.');
      onPaid();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="card--compact stack-sm">
      <div className="row-between">
        <div>
          <h2 className="section-title">
            {person.name} {person.isGuest && <span className="text-xs muted">(guest)</span>}
          </h2>
          <p className="caption">{person.netPaise >= 0 ? 'Owes you' : 'You owe'}</p>
          {person.fronting && (
            <p className="caption">
              You paid {person.fronting.youPaid} of the last {person.fronting.together} bill{person.fronting.together === 1 ? '' : 's'} together.
            </p>
          )}
        </div>
        <Money paise={person.netPaise} signed currency={person.currency} />
      </div>
      <ul className="list">
        {person.groups.map((group) => (
          <li key={group.groupId}>
            <Link to={`/app/groups/${group.groupId}?tab=balances`} className="list-item list-item--nowrap">
              <span>
                <span className="item-title">{group.groupName}</span>
                <span className="caption">
                  {group.direction === 'you_owe' ? 'You pay' : 'They pay'}
                  {group.openSince ? ` · open since ${group.openSince}` : ''}
                  {group.dueOn ? ` · due ${group.dueOn}` : ''}
                </span>
              </span>
              <Money paise={group.amountPaise} currency={group.currency} />
            </Link>
          </li>
        ))}
      </ul>
      {shown.length > 0 && (
        <ul className="list">
          {shown.map((piece) => {
            const key = pieceKey(piece);
            const label = piece.description ?? `Rest of ${piece.groupName}`;
            const meta = [piece.groupName, piece.expenseDate].filter(Boolean).join(' · ');
            return (
              <li key={key} className="list-item list-item--nowrap">
                <span>
                  {receiving && piece.direction === 'owes_you' ? (
                    <label className="row text-sm">
                      <input
                        type="checkbox"
                        className="checkbox"
                        checked={chosen.includes(key)}
                        onChange={(e) => setChosen((current) => (e.target.checked ? [...current, key] : current.filter((id) => id !== key)))}
                      />
                      <span>
                        <span className="item-title">{label}</span>
                        <span className="caption">{meta}</span>
                      </span>
                    </label>
                  ) : piece.expenseId ? (
                    <Link to={`/app/groups/${piece.groupId}/expenses/${piece.expenseId}`}>
                      <span className="item-title">{label}</span>
                      <span className="caption">{meta}</span>
                    </Link>
                  ) : (
                    <span>
                      <span className="item-title">{label}</span>
                      <span className="caption">{meta}</span>
                    </span>
                  )}
                </span>
                <Money paise={piece.amountPaise} currency={person.currency} />
              </li>
            );
          })}
        </ul>
      )}
      {person.pieces.length > 3 && (
        <button type="button" className="btn btn--ghost" onClick={() => setExpanded((open) => !open)}>
          {expanded ? 'Show fewer bills' : `Show all ${person.pieces.length} bills`}
        </button>
      )}
      {person.netPaise !== 0 && (
        <form
          className="person-pay"
          onSubmit={(e) => {
            e.preventDefault();
            void record(receiving ? 'selected' : 'oldest');
          }}
        >
          <TextField label="Amount" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
          <Button type="submit" loading={busy}>
            {receiving ? 'Apply payment' : 'Record payment'}
          </Button>
        </form>
      )}
      {paying && <p className="caption">This pays the oldest open bills first, one payment in each group it touches.</p>}
      {receiving && <p className="caption">Tick the bills this money covers. The oldest ticked bill is paid first.</p>}
      <button
        type="button"
        className="btn btn--ghost"
        onClick={() => {
          void navigator.clipboard.writeText(messageFor(person)).then(
            () => toast.success('Message copied.'),
            () => toast.info(messageFor(person)),
          );
        }}
      >
        Copy message
      </button>
    </Card>
  );
}

function messageFor(person: Person) {
  const lines = person.groups.map((group) => `${group.groupName}: ${formatMoney(group.amountPaise, { currency: group.currency })}`);
  const net = formatMoney(Math.abs(person.netPaise), { currency: person.currency });
  const who = person.netPaise < 0 ? `I owe you ${net}` : `You owe me ${net}`;
  return `Hi ${person.name.split(' ')[0]}, ${who} across our groups. ${lines.join('; ')}.${person.upiId ? ` UPI: ${person.upiId}` : ''}`;
}
