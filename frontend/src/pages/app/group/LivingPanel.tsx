import { useState } from 'react';
import { Button, Card, Money, SectionTitle, TextField } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { parseAmount, titleCase } from '../../../lib/format';
import { toast } from '../../../lib/toast';
import type { GroupDetail } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';

type Overview = {
  kind: GroupDetail['kind'];
  trip: { dayCount: number; yourSharePaise: number; perDayPaise: number } | null;
  month: {
    month: string;
    lines: Array<{ userId: string; name: string; paidPaise: number; sharePaise: number; netPaise: number }>;
    bills: Array<{ name: string; category: string; paidPaise: number; open: boolean }>;
  } | null;
};

export function LivingPanel({ group, refreshKey, onChanged }: { group: GroupDetail; refreshKey: number; onChanged: () => void }) {
  const { data, reload } = useApi<Overview>(`/groups/${group.id}/overview?r=${refreshKey}`);
  const [paying, setPaying] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  if (!data || (!data.trip && !data.month)) return null;
  const archived = group.archivedAt !== null;

  async function markPaid(name: string) {
    const paise = parseAmount(amount, group.currency);
    if (!paise) {
      toast.error('Enter the amount.');
      return;
    }
    setBusy(true);
    try {
      await api(`/groups/${group.id}/home-bills`, { method: 'POST', body: { name, amountPaise: paise } });
      setPaying(null);
      setAmount('');
      toast.success(`${name} recorded.`);
      reload();
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack section-head">
      {data.trip && (
        <Card className="card--compact">
          <SectionTitle subtitle={`${data.trip.dayCount} day${data.trip.dayCount === 1 ? '' : 's'} with expenses.`}>This trip</SectionTitle>
          <p className="text-sm">
            Your share <Money paise={data.trip.yourSharePaise} />
            {data.trip.dayCount > 0 && (
              <>
                {' '}
                · about <Money paise={data.trip.perDayPaise} /> a day
              </>
            )}
          </p>
        </Card>
      )}
      {data.month && (
        <Card className="card--compact stack-sm">
          <SectionTitle subtitle="The usual household bills, then what each person paid against their share.">
            Close {titleCase(data.month.month)}
          </SectionTitle>
          <ul className="list">
            {data.month.bills.map((bill) => (
              <li key={bill.name} className="list-item list-item--nowrap">
                <span>
                  <span className="item-title">{bill.name}</span>
                  <span className="caption">{bill.open ? 'Still open' : 'Paid'}</span>
                </span>
                {bill.open && !archived ? (
                  paying === bill.name ? (
                    <form
                      className="row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void markPaid(bill.name);
                      }}
                    >
                      <TextField label={`${bill.name} amount`} inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} />
                      <Button type="submit" loading={busy}>
                        Save
                      </Button>
                    </form>
                  ) : (
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setAmount('');
                        setPaying(bill.name);
                      }}
                    >
                      Mark paid
                    </Button>
                  )
                ) : (
                  <Money paise={bill.paidPaise} />
                )}
              </li>
            ))}
          </ul>
          <ul className="list">
            {data.month.lines.map((line) => (
              <li key={line.userId} className="list-item list-item--nowrap">
                <span>
                  <span className="item-title">{line.name}</span>
                  <span className="caption">
                    Paid <Money paise={line.paidPaise} /> · share <Money paise={line.sharePaise} />
                  </span>
                </span>
                <Money paise={line.netPaise} signed />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
