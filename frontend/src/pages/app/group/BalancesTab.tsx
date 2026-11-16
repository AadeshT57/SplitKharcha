import { useState } from 'react';
import { Badge, Button, Card, ErrorState, Money, SectionTitle, Spinner } from '../../../components/ui';
import { api, errorMessage } from '../../../lib/api';
import { toast } from '../../../lib/toast';
import { formatMoney } from '../../../lib/format';
import { upiPayLink } from '../../../lib/upi';
import type { BalancesResponse, GroupDetail, SuggestedTransfer } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';
import type { SettlementPrefill } from './SettlementForm';

/** What is still left to pay once repayments awaiting confirmation arrive. */
const remainingOf = (t: SuggestedTransfer) => Math.max(0, t.amountPaise - t.pendingPaise);

function upiLink(t: SuggestedTransfer, groupName: string): string {
  return upiPayLink({
    payeeVpa: t.toUpiId ?? '',
    payeeName: t.toName,
    amountPaise: remainingOf(t),
    note: `SplitKharcha: ${groupName}`,
  });
}

export function BalancesTab({
  group,
  currentUserId,
  refreshKey,
  onSettle,
  onReviewRepayments,
}: {
  group: GroupDetail;
  currentUserId: string;
  refreshKey: number;
  onSettle: ((prefill: SettlementPrefill) => void) | undefined;
  onReviewRepayments: () => void;
}) {
  const { data, error, loading, reload } = useApi<BalancesResponse>(`/groups/${group.id}/balances?r=${refreshKey}`);
  const [reminding, setReminding] = useState<string | null>(null);

  if (loading && !data) return <Spinner label="Calculating balances…" />;
  if (error) return <ErrorState message={error.message} onRetry={reload} />;
  if (!data) return null;

  const isOwner = group.myRole === 'OWNER';
  const archived = group.archivedAt !== null;
  const maxAbs = Math.max(1, ...data.balances.map((b) => Math.abs(b.netPaise)));
  const money = (paise: number) => formatMoney(paise, { currency: group.currency });
  const you = (id: string, name: string, capital = false) => (id === currentUserId ? (capital ? 'You' : 'you') : name);
  // Pending repayments that don't line up with a suggested transfer still need to be visible.
  const otherPending = data.pendingRepayments.filter(
    (p) => !data.suggestedTransfers.some((t) => t.fromUserId === p.fromUserId && t.toUserId === p.toUserId),
  );

  async function remind(t: SuggestedTransfer) {
    setReminding(t.fromUserId);
    try {
      const res = await api<{ sent: boolean; reason?: string }>(`/groups/${group.id}/reminders`, { method: 'POST', body: { userId: t.fromUserId } });
      if (res.sent) toast.success(`Reminder emailed to ${t.fromName}.`);
      else toast.info(`${t.fromName} has turned off payment reminders.`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setReminding(null);
    }
  }

  async function copy(text: string, success = 'UPI ID copied.') {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(success);
    } catch {
      toast.info(text);
    }
  }

  function paymentLine(t: SuggestedTransfer) {
    const remaining = remainingOf(t);
    const who = t.fromUserId === currentUserId ? `You pay ${t.toName}` : `${t.fromName} pays ${t.toName}`;
    return `${who} ${formatMoney(remaining, { currency: group.currency })} for ${group.name}${t.toUpiId ? `. UPI: ${t.toUpiId}` : ''}.`;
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
              {(b.pendingOutPaise > 0 || b.pendingInPaise > 0) && (
                <p className="text-xs muted">
                  {[
                    b.pendingOutPaise > 0 && `${money(b.pendingOutPaise)} paid, awaiting confirmation`,
                    b.pendingInPaise > 0 && `${money(b.pendingInPaise)} received, still to confirm`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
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
        <SectionTitle subtitle="The fewest payments that clear every balance.">Simplest way to settle</SectionTitle>
        {data.suggestedTransfers.length === 0 && data.pendingRepayments.length === 0 && (
          <p className="callout callout--success">Everyone is settled up. 🎉</p>
        )}
        {data.suggestedTransfers.length > 0 && (
          <ul>
            {data.suggestedTransfers.map((t) => {
              const remaining = remainingOf(t);
              const covered = remaining === 0;
              const canRecord =
                onSettle && !covered && (isOwner || t.fromUserId === currentUserId || t.toUserId === currentUserId);
              return (
                <li key={`${t.fromUserId}-${t.toUserId}`} className="transfer">
                  <span>
                    <span>
                      <strong>{you(t.fromUserId, t.fromName, true)}</strong> pay{t.fromUserId === currentUserId ? '' : 's'}{' '}
                      <strong>{you(t.toUserId, t.toName)}</strong>{' '}
                      <span className="strong num">{money(remaining > 0 ? remaining : t.amountPaise)}</span>
                      {covered && (
                        <>
                          {' '}
                          <Badge tone="warning">Awaiting {t.toUserId === currentUserId ? 'you' : t.toName.split(' ')[0]}</Badge>
                        </>
                      )}
                    </span>
                    {t.pendingPaise > 0 && (
                      <span className="text-xs muted block">
                        {covered
                          ? `Already paid. ${t.toUserId === currentUserId ? 'Confirm it once you have the money' : `Waiting for ${t.toName} to confirm`}.`
                          : `${money(t.pendingPaise)} already paid and awaiting confirmation; ${money(t.amountPaise)} in total.`}
                      </span>
                    )}
                  </span>
                  <span className="row">
                    {covered && t.toUserId === currentUserId && (
                      <Button variant="secondary" onClick={onReviewRepayments}>
                        Review
                      </Button>
                    )}
                    {t.toUpiId && !archived && !covered && (
                      <>
                        <a className="btn btn--primary" href={upiLink(t, group.name)}>
                          Pay via UPI
                        </a>
                        <Button variant="ghost" onClick={() => void copy(t.toUpiId!)} title="Copy UPI ID for apps that don't open links">
                          Copy UPI ID
                        </Button>
                      </>
                    )}
                    {t.fromUserId === currentUserId && !archived && !covered && (
                      <Button variant="ghost" onClick={() => void copy(paymentLine(t), 'Message copied.')}>
                        Copy message
                      </Button>
                    )}
                    {t.canRemind && !archived && (
                      <Button variant="ghost" loading={reminding === t.fromUserId} onClick={() => void remind(t)}>
                        Remind
                      </Button>
                    )}
                    {canRecord && (
                      <Button
                        variant="secondary"
                        onClick={() =>
                          onSettle({
                            fromUserId: t.fromUserId,
                            toUserId: t.toUserId,
                            amountPaise: remaining,
                            ...(t.toUpiId ? { method: 'UPI' as const } : {}),
                          })
                        }
                      >
                        Record
                      </Button>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
        {otherPending.length > 0 && (
          <div className="stack-sm divider-top">
            <p className="text-sm strong">Awaiting confirmation</p>
            <ul className="stack-sm">
              {otherPending.map((p) => (
                <li key={`${p.fromUserId}-${p.toUserId}`} className="row-between text-sm">
                  <span>
                    {you(p.fromUserId, p.fromName, true)} paid {you(p.toUserId, p.toName)}{' '}
                    <span className="strong num">{money(p.amountPaise)}</span>
                    {p.count > 1 && <span className="muted"> ({p.count} payments)</span>}
                  </span>
                  {p.toUserId === currentUserId && (
                    <Button variant="ghost" onClick={onReviewRepayments}>
                      Review
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-xs muted divider-top">
          SplitKharcha never moves money. After paying by cash, UPI or bank transfer, press <strong>Record</strong>. Balances update once the
          person you paid confirms they received it.
        </p>
      </Card>
    </div>
  );
}
