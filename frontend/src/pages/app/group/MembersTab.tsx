import { useState, type FormEvent } from 'react';
import { Alert, Badge, Button, Card, ConfirmDialog, Input, SectionTitle } from '../../../components/ui';
import { ApiError, api, errorMessage } from '../../../lib/api';
import { formatDate, formatMoney } from '../../../lib/format';
import type { GroupDetail, GroupMember, Invitation } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';

export function MembersTab({
  group,
  currentUserId,
  onChanged,
  onLeft,
}: {
  group: GroupDetail;
  currentUserId: string;
  onChanged: () => void;
  onLeft: () => void;
}) {
  const isOwner = group.myRole === 'OWNER';
  const archived = group.archivedAt !== null;
  const [removing, setRemoving] = useState<GroupMember | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function changeRole(member: GroupMember, role: 'OWNER' | 'MEMBER') {
    setError(null);
    try {
      await api(`/groups/${group.id}/members/${member.id}`, { method: 'PATCH', body: { role } });
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function remove() {
    if (!removing) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/groups/${group.id}/members/${removing.id}`, { method: 'DELETE' });
      const self = removing.id === currentUserId;
      setRemoving(null);
      if (self) onLeft();
      else onChanged();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'OUTSTANDING_BALANCE') {
        const balance = (err.details as { balancePaise?: number } | undefined)?.balancePaise ?? 0;
        setError(`${err.message} Current balance: ${formatMoney(balance, { signed: true })}.`);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="members-layout">
      <Card>
        <SectionTitle>Members</SectionTitle>
        {error && !removing && (
          <div className="section-head">
            <Alert>{error}</Alert>
          </div>
        )}
        <ul className="list">
          {group.members.map((m) => (
            <li key={m.id} className="list-item">
              <span className="min-w-0">
                <span className="item-title">
                  {m.name} {m.id === currentUserId && <span className="muted">(you)</span>}
                </span>
                <span className="caption break-words">
                  {m.email} · joined {formatDate(m.joinedAt)}
                </span>
              </span>
              <span className="row">
                <Badge tone={m.role === 'OWNER' ? 'primary' : 'neutral'}>{m.role === 'OWNER' ? 'Owner' : 'Member'}</Badge>
                {isOwner && !archived && m.id !== currentUserId && (
                  <>
                    <Button variant="ghost" onClick={() => void changeRole(m, m.role === 'OWNER' ? 'MEMBER' : 'OWNER')}>
                      {m.role === 'OWNER' ? 'Make member' : 'Make owner'}
                    </Button>
                    <Button variant="ghost" onClick={() => setRemoving(m)}>
                      Remove
                    </Button>
                  </>
                )}
                {m.id === currentUserId && !archived && (
                  <Button variant="ghost" onClick={() => setRemoving(m)}>
                    Leave
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      </Card>

      {isOwner && !archived && (
        <div className="side-stack">
          <AddMemberCard groupId={group.id} onAdded={onChanged} />
          <InviteLinksCard groupId={group.id} />
        </div>
      )}

      <ConfirmDialog
        open={removing !== null}
        title={removing?.id === currentUserId ? 'Leave this group?' : `Remove ${removing?.name}?`}
        message={
          removing?.id === currentUserId
            ? 'You will lose access to this group’s expenses. You can only leave once your balance is settled.'
            : 'They will lose access to this group immediately. Members can only be removed once their balance is settled.'
        }
        confirmLabel={removing?.id === currentUserId ? 'Leave group' : 'Remove'}
        danger
        loading={busy}
        error={error}
        onConfirm={() => void remove()}
        onClose={() => {
          setRemoving(null);
          setError(null);
        }}
      />
    </div>
  );
}

function AddMemberCard({ groupId, onAdded }: { groupId: string; onAdded: () => void }) {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const { member } = await api<{ member: GroupMember }>(`/groups/${groupId}/members`, { method: 'POST', body: { email } });
      setMessage({ tone: 'success', text: `${member.name} was added to the group.` });
      setEmail('');
      onAdded();
    } catch (err) {
      setMessage({ tone: 'error', text: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="stack">
      <SectionTitle subtitle="For people who already have a verified SplitKharcha account.">Add by email</SectionTitle>
      <form onSubmit={onSubmit} className="inline-form" noValidate>
        <label htmlFor="add-member-email" className="sr-only">
          Email address
        </label>
        <Input id="add-member-email" type="email" placeholder="friend@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button type="submit" loading={busy} disabled={!email}>
          Add
        </Button>
      </form>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </Card>
  );
}

function InviteLinksCard({ groupId }: { groupId: string }) {
  const { data, reload } = useApi<{ invitations: Invitation[] }>(`/groups/${groupId}/invitations`);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function create() {
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const res = await api<{ inviteUrl: string }>(`/groups/${groupId}/invitations`, { method: 'POST', body: { maxUses: 10 } });
      setLink(res.inviteUrl);
      reload();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function revoke(id: string) {
    try {
      await api(`/groups/${groupId}/invitations/${id}`, { method: 'DELETE' });
      reload();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <Card className="stack">
      <SectionTitle subtitle="Anyone with a verified account and this link can join. Links expire and can be revoked.">Invite link</SectionTitle>
      {error && <Alert>{error}</Alert>}
      {link ? (
        <div className="stack-sm">
          <label htmlFor="invite-link" className="sr-only">
            Invitation link
          </label>
          <Input id="invite-link" readOnly value={link} onFocus={(e) => e.currentTarget.select()} />
          <div className="row">
            <Button
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              }}
            >
              {copied ? 'Copied ✓' : 'Copy link'}
            </Button>
            <Button variant="ghost" onClick={() => setLink(null)}>
              Done
            </Button>
          </div>
          <p className="text-xs muted">This link is shown only once. Create a new one if you lose it.</p>
        </div>
      ) : (
        <div>
          <Button variant="secondary" loading={busy} onClick={() => void create()}>
            Create invite link
          </Button>
        </div>
      )}
      {data && data.invitations.length > 0 && (
        <ul className="list divider-top text-xs">
          {data.invitations.map((inv) => (
            <li key={inv.id} className="list-item list-item--tight list-item--nowrap">
              <span className="muted">
                Used {inv.useCount}/{inv.maxUses} · expires {formatDate(inv.expiresAt)}
              </span>
              <Button variant="ghost" onClick={() => void revoke(inv.id)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
