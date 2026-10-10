import { useState } from 'react';
import { Alert, Button, Card, ErrorState, Money, SectionTitle, Spinner } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { amountToInput, formatMoney } from '../../../lib/format';
import type { Balance, GroupDetail, SuggestedTransfer } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';
import type { SettlementPrefill } from './SettlementForm';

/** NPCI UPI deep link. Opens the payer's UPI app with the amount filled in; nothing is charged by SpendCircle. */
function upiLink(t: SuggestedTransfer, groupName: string): string {
  const params = new URLSearchParams({
    pa: t.toUpiId ?? '',
    pn: t.toName,
    am: amountToInput(t.amountPaise, 'INR'),
    cu: 'INR',
    tn: `SpendCircle: ${groupName}`.slice(0, 50),
  });
  return `upi://pay?${params.toString()}`;
}

export function BalancesTab({
  group,
  currentUserId,
  refreshKey,
  onSettle,
}: {
  group: GroupDetail;
  currentUserId: string;
  refreshKey: number;
  onSettle: ((prefill: SettlementPrefill) => void) | undefined;
}) {
  const { data, error, loading, reload } = useApi<{ balances: Balance[]; suggestedTransfers: SuggestedTransfer[] }>(
    `/groups/${group.id}/balances?r=${refreshKey}`,
  );
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);
  const [reminding, setReminding] = useState<string | null>(null);

  if (loading && !data) return <Spinner label="Calculating balances…" />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;

  const isOwner = group.myRole === 'OWNER';
  const archived = group.archivedAt !== null;
  const maxAbs = Math.max(1, ...data.balances.map((b) => Math.abs(b.netPaise)));

  async function remind(t: SuggestedTransfer) {
    setReminding(t.fromUserId);
    setNotice(null);
    try {
      const res = await api<{ sent: boolean; reason?: string }>(`/groups/${group.id}/reminders`, { method: 'POST', body: { userId: t.fromUserId } });
      setNotice(
        res.sent
          ? { tone: 'success', text: `Reminder emailed to ${t.fromName}.` }
          : { tone: 'info', text: `${t.fromName} has turned off payment reminders.` },
      );
    } catch (err) {
      setNotice({ tone: 'error', text: errorMessage(err) });
    } finally {
      setReminding(null);
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setNotice({ tone: 'success', text: 'UPI ID copied.' });
    } catch {
      setNotice({ tone: 'info', text: `UPI ID: ${text}` });
    }
  }

  return (
    <div className="columns columns--equal">
      <Card>
        <SectionTitle subtitle="Positive means the member is owed money; negative means they owe.">Net balances</SectionTitle>
        <ul className="stack-sm">
          {data.balances.map((b) => (
            <li key={b.userId}>
              <div className="row-between nowrap text-sm">
                <span className="strong">
                  {b.name}
                  {b.userId === currentUserId && ' (you)'}
                  {!b.isMember && <span className="text-xs muted"> former member</span>}
                </span>
                <Money paise={b.netPaise} signed />
              </div>
              <div className="balance-bar" aria-hidden="true">
                <div className="balance-bar__half balance-bar__half--negative">
                  {b.netPaise < 0 && <div className="balance-bar__negative" style={{ width: `${(Math.abs(b.netPaise) / maxAbs) * 100}%` }} />}
                </div>
                <div className="balance-bar__half">
                  {b.netPaise > 0 && <div className="balance-bar__positive" style={{ width: `${(b.netPaise / maxAbs) * 100}%` }} />}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <SectionTitle subtitle="The fewest repayments that clear every balance.">Simplest way to settle</SectionTitle>
        {notice && <Alert tone={notice.tone}>{notice.text}</Alert>}
        {data.suggestedTransfers.length === 0 ? (
          <p className="callout callout--success">Everyone is settled up. 🎉</p>
        ) : (
          <ul>
            {data.suggestedTransfers.map((t) => {
              const canRecord = onSettle && (isOwner || t.fromUserId === currentUserId || t.toUserId === currentUserId);
              return (
                <li key={`${t.fromUserId}-${t.toUserId}`} className="transfer">
                  <span>
                    <strong>{t.fromUserId === currentUserId ? 'You' : t.fromName}</strong> pay{t.fromUserId === currentUserId ? '' : 's'}{' '}
                    <strong>{t.toUserId === currentUserId ? 'you' : t.toName}</strong>{' '}
                    <span className="strong num">{formatMoney(t.amountPaise, { currency: group.currency })}</span>
                  </span>
                  <span className="row">
                    {t.toUpiId && !archived && (
                      <>
                        <a className="btn btn--primary" href={upiLink(t, group.name)}>
                          Pay via UPI
                        </a>
                        <Button variant="ghost" onClick={() => void copy(t.toUpiId!)} title="Copy UPI ID for apps that don't open links">
                          Copy UPI ID
                        </Button>
                      </>
                    )}
                    {t.canRemind && !archived && (
                      <Button variant="ghost" loading={reminding === t.fromUserId} onClick={() => void remind(t)}>
                        Remind
                      </Button>
                    )}
                    {canRecord && (
                      <Button variant="secondary" onClick={() => onSettle({ fromUserId: t.fromUserId, toUserId: t.toUserId, amountPaise: t.amountPaise })}>
                        Record
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {data.suggestedTransfers.some((t) => t.toUpiId) && (
          <p className="text-xs muted divider-top">
            UPI opens your payment app; SpendCircle never sees or verifies the payment. After paying, press <strong>Record</strong> so balances update.
          </p>
        )}
      </Card>
    </div>
  );
}
