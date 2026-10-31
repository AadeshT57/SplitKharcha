import { Archive, FolderOpen, Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Badge, Button, Card, EmptyState, ErrorState, Field, Modal, Money, PageHeader, Select, Spinner, Tabs, TextField, Textarea } from '../../components/ui';
import { ApiError, api } from '../../lib/api';
import { CURRENCY_CODES } from '../../lib/format';
import type { GroupSummary } from '../../lib/types';
import { useApi } from '../../lib/useApi';

type Filter = 'active' | 'archived';

export function GroupsPage() {
  const [filter, setFilter] = useState<Filter>('active');
  const [creating, setCreating] = useState(false);
  const { data, error, loading, reload } = useApi<{ groups: GroupSummary[] }>(`/groups?status=${filter}`);

  return (
    <>
      <PageHeader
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
      {loading && !data && <Spinner label="Loading groups…" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && data.groups.length === 0 && (
        <EmptyState
          title={filter === 'active' ? 'No active groups' : 'No archived groups'}
          description={filter === 'active' ? 'Create a group and invite the people you share expenses with.' : 'Archived groups appear here.'}
          action={filter === 'active' ? <Button onClick={() => setCreating(true)}>Create a group</Button> : undefined}
        />
      )}
      {data && data.groups.length > 0 && (
        <ul className="grid-3">
          {data.groups.map((g) => (
            <li key={g.id}>
              <Link to={`/app/groups/${g.id}`} className="group-card-link">
                <Card as="div" className="group-card">
                  <div className="row-between nowrap align-start">
                    <h2 className="section-title">{g.name}</h2>
                    {g.myRole === 'OWNER' && <Badge tone="primary">Owner</Badge>}
                  </div>
                  {g.description && <p className="group-card__description">{g.description}</p>}
                  <p className="group-card__meta">
                    {g.memberCount} member{g.memberCount === 1 ? '' : 's'} · {g.expenseCount} expense{g.expenseCount === 1 ? '' : 's'}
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
          ))}
        </ul>
      )}
      <CreateGroupModal open={creating} onClose={() => setCreating(false)} />
    </>
  );
}

function CreateGroupModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give your group a name.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { group } = await api<{ group: { id: string } }>('/groups', { method: 'POST', body: { name, description: description || undefined, currency } });
      navigate(`/app/groups/${group.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the group.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Create a group">
      <form onSubmit={onSubmit} className="stack" noValidate>
        {error && <Alert>{error}</Alert>}
        <TextField label="Group name" placeholder="Goa trip, Flat 4B…" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        <Field label="Description (optional)">
          {({ id }) => <Textarea id={id} maxLength={500} value={description} onChange={(e) => setDescription(e.target.value)} />}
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
