import { Archive, FolderOpen, Pin, Plus, UsersRound } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Modal, Money, PageHeader, Select, Skeleton, Tabs, TextField, Textarea } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { groupHue, pinnedGroupIds, togglePinnedGroup } from '../../lib/localPrefs';
import { toast } from '../../lib/toast';
import { CURRENCY_CODES } from '../../lib/format';
import type { GroupSummary } from '../../lib/types';
import { useApi } from '../../lib/useApi';

type Filter = 'active' | 'archived';
type Kind = GroupSummary['kind'];
type KindFilter = 'ALL' | Kind;

const KINDS: Array<{ id: Kind; label: string; badge: string; hint: string; tone: 'neutral' | 'accent' | 'primary' }> = [
  { id: 'TRIP', label: 'Trips', badge: 'Trip', hint: 'Days and a cost per day', tone: 'accent' },
  { id: 'HOME', label: 'Households', badge: 'Household', hint: 'A month to close', tone: 'primary' },
  { id: 'GENERAL', label: 'General', badge: 'General', hint: 'Everyday shared costs', tone: 'neutral' },
];

function kindOf(value: string | null): KindFilter {
  return value === 'TRIP' || value === 'HOME' || value === 'GENERAL' ? value : 'ALL';
}

export function GroupsPage() {
  const [params, setParams] = useSearchParams();
  const kind = kindOf(params.get('kind'));
  const [filter, setFilter] = useState<Filter>('active');
  const [creating, setCreating] = useState(false);
  const [pins, setPins] = useState<string[]>(() => pinnedGroupIds());
  const { data, error, loading, reload } = useApi<{ groups: GroupSummary[] }>(`/groups?status=${filter}`);
  const groups = useMemo(() => {
    const list = data?.groups ?? [];
    return [...list].sort((a, b) => Number(pins.includes(b.id)) - Number(pins.includes(a.id)));
  }, [data, pins]);
  const visible = kind === 'ALL' ? groups : groups.filter((group) => group.kind === kind);
  const sections = KINDS.map((entry) => ({ ...entry, groups: groups.filter((group) => group.kind === entry.id) })).filter((entry) => entry.groups.length > 0);

  function setKind(next: KindFilter) {
    const nextParams = new URLSearchParams(params);
    if (next === 'ALL') nextParams.delete('kind');
    else nextParams.set('kind', next);
    setParams(nextParams, { replace: true });
  }

  return (
    <>
      <PageHeader
        icon={UsersRound}
        title="Groups"
        description="Trips, households and anything else you share costs for."
        actions={
          <Button onClick={() => setCreating(true)}>
            <Plus size={16} aria-hidden="true" />
            New group
          </Button>
        }
      />
      <Tabs
        tabs={[
          { id: 'active', label: 'Active', icon: FolderOpen },
          { id: 'archived', label: 'Archived', icon: Archive },
        ]}
        active={filter}
        onChange={setFilter}
      />
      {data && data.groups.length > 0 && (
        <div className="kind-filters" role="toolbar" aria-label="Group type">
          <button type="button" className={kind === 'ALL' ? 'kind-filters__chip is-on' : 'kind-filters__chip'} aria-pressed={kind === 'ALL'} onClick={() => setKind('ALL')}>
            All <span className="kind-filters__count">{groups.length}</span>
          </button>
          {KINDS.map((entry) => {
            const count = groups.filter((group) => group.kind === entry.id).length;
            return (
              <button
                key={entry.id}
                type="button"
                className={kind === entry.id ? 'kind-filters__chip is-on' : 'kind-filters__chip'}
                aria-pressed={kind === entry.id}
                onClick={() => setKind(entry.id)}
              >
                {entry.label} <span className="kind-filters__count">{count}</span>
              </button>
            );
          })}
        </div>
      )}
      {loading && !data && <Skeleton rows={3} label="Loading groups" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && data.groups.length === 0 && (
        <EmptyState
          title={filter === 'active' ? 'No active groups' : 'No archived groups'}
          description={filter === 'active' ? 'Create a group and invite the people you share expenses with.' : 'Archived groups appear here.'}
          action={filter === 'active' ? <Button onClick={() => setCreating(true)}>Create a group</Button> : undefined}
        />
      )}
      {data && groups.length > 0 && visible.length === 0 && (
        <EmptyState
          title={`No ${KINDS.find((entry) => entry.id === kind)?.label.toLowerCase() ?? 'groups'}`}
          description="This filter is empty. Choose another type, or set a group’s kind when you edit it."
        />
      )}
      {kind === 'ALL'
        ? sections.map((section) => (
            <section key={section.id} className="group-kind" aria-labelledby={`kind-${section.id}`}>
              <div className="group-kind__head">
                <h2 id={`kind-${section.id}`} className="group-kind__title">
                  {section.label}
                </h2>
                <p className="caption">{section.hint}</p>
              </div>
              <GroupGrid groups={section.groups} pins={pins} canPin={filter === 'active'} onPin={(id) => setPins(togglePinnedGroup(id))} />
            </section>
          ))
        : visible.length > 0 && <GroupGrid groups={visible} pins={pins} canPin={filter === 'active'} onPin={(id) => setPins(togglePinnedGroup(id))} />}
      <CreateGroupModal open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function GroupGrid({ groups, pins, canPin, onPin }: { groups: GroupSummary[]; pins: string[]; canPin: boolean; onPin: (id: string) => void }) {
  return (
    <ul className="grid-3">
      {groups.map((g) => {
        const meta = KINDS.find((entry) => entry.id === g.kind)!;
        return (
          <li key={g.id} className="group-tile">
            {canPin && (
              <button
                type="button"
                className={pins.includes(g.id) ? 'group-pin is-on' : 'group-pin'}
                aria-pressed={pins.includes(g.id)}
                aria-label={pins.includes(g.id) ? `Unpin ${g.name}` : `Pin ${g.name}`}
                onClick={() => onPin(g.id)}
              >
                <Pin size={16} aria-hidden="true" />
              </button>
            )}
            <Link to={`/app/groups/${g.id}`} className="group-card-link">
              <Card as="div" className={`group-card group-card--${g.kind.toLowerCase()}`}>
                <div className="group-card__top">
                  <span className="group-mark" style={{ background: groupHue(g.name) }} aria-hidden="true">
                    {g.name.trim().charAt(0).toUpperCase()}
                  </span>
                  <h2 className="group-card__name">{g.name}</h2>
                </div>
                <p className="group-card__description">{g.description || '\u00a0'}</p>
                <div className="group-card__badges">
                  <Badge tone={meta.tone}>{meta.badge}</Badge>
                  {g.myRole === 'OWNER' && <Badge tone="primary">Owner</Badge>}
                </div>
                <p className="group-card__meta">
                  {g.memberCount} member{g.memberCount === 1 ? '' : 's'} · {g.expenseCount} expense{g.expenseCount === 1 ? '' : 's'}
                  {g.paymentsWaiting > 0 ? ` · ${g.paymentsWaiting} payment${g.paymentsWaiting === 1 ? '' : 's'} waiting` : ''}
                </p>
                <div className="group-card__footer">
                  <span>
                    <span className="caption">Total spent</span>
                    <Money paise={g.totalSpentPaise} currency={g.currency} />
                  </span>
                  <span className="text-right">
                    <span className="caption">{g.myBalancePaise >= 0 ? 'You are owed' : 'You owe'}</span>
                    <Money paise={g.myBalancePaise} signed currency={g.currency} />
                  </span>
                </div>
              </Card>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function CreateGroupModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [kind, setKind] = useState<'GENERAL' | 'TRIP' | 'HOME'>('GENERAL');
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      toast.error('Give your group a name.');
      return;
    }
    setSubmitting(true);
    try {
      const { group } = await api<{ group: { id: string } }>('/groups', { method: 'POST', body: { name, description: description || undefined, currency, kind } });
      navigate(`/app/groups/${group.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Could not create the group.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Create a group">
      <form onSubmit={onSubmit} className="stack" noValidate>
        <TextField label="Group name" placeholder="Goa trip, Flat 4B…" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <Field label="Description (optional)">
          {({ id }) => <Textarea id={id} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        <Field label="What kind of group">
          {({ id }) => (
            <Select id={id} value={kind} onChange={(e) => setKind(e.target.value as 'GENERAL' | 'TRIP' | 'HOME')}>
              <option value="GENERAL">General</option>
              <option value="TRIP">Trip — days and a cost per day</option>
              <option value="HOME">Household — a month to close</option>
            </Select>
          )}
        </Field>
        <Field label="Currency" hint="Balances are kept in this currency. Expenses paid in other currencies are converted at a rate you enter.">
          {({ id, describedBy }) => (
            <Select id={id} aria-describedby={describedBy} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCY_CODES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="actions">
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={submitting}>
            Create group
          </Button>
        </div>
      </form>
    </Modal>
  );
}
