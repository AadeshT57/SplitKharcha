import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, Button, CategoryBadge, EmptyState, ErrorState, Field, Input, Money, PaginationControls, Select, Skeleton } from '../../../components/ui';
import { toQuery } from '../../../lib/api';
import { formatDate, formatMoney, formatRelative, parseAmount, titleCase } from '../../../lib/format';
import { EXPENSE_CATEGORIES, type Expense, type GroupDetail, type Pagination, type SplitType } from '../../../lib/types';
import { useApi } from '../../../lib/useApi';

type Filters = { q: string; category: string; paidById: string; participantId: string; from: string; to: string; min: string; max: string; sort: string };
const EMPTY: Filters = { q: '', category: '', paidById: '', participantId: '', from: '', to: '', min: '', max: '', sort: 'date_desc' };

const SPLIT_SHORT: Record<SplitType, string> = { EQUAL: 'Equal', EXACT: 'Exact', PERCENTAGE: 'Percent', SHARES: 'Shares', ITEMIZED: 'Itemised' };

export function ExpensesTab({ group, refreshKey, onAdd }: { group: GroupDetail; refreshKey: number; onAdd?: () => void }) {
  const currency = group.currency;
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [debouncedQ, setDebouncedQ] = useState('');
  const [page, setPage] = useState(1);
  const [showFilters, setShowFilters] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(filters.q), 300);
    return () => clearTimeout(t);
  }, [filters.q]);

  const query = toQuery({
    q: debouncedQ,
    category: filters.category,
    paidById: filters.paidById,
    participantId: filters.participantId,
    from: filters.from,
    to: filters.to,
    minAmountPaise: filters.min ? (parseAmount(filters.min, currency) ?? undefined) : undefined,
    maxAmountPaise: filters.max ? (parseAmount(filters.max, currency) ?? undefined) : undefined,
    sort: filters.sort,
    page,
    pageSize: 20,
    r: refreshKey,
  });
  const { data, error, loading, reload } = useApi<{ expenses: Expense[]; pagination: Pagination; filteredTotalPaise: number }>(
    `/groups/${group.id}/expenses${query}`,
  );

  const update = (key: keyof Filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setFilters((f) => ({ ...f, [key]: e.target.value }));
    setPage(1);
  };
  const activeFilterCount = (Object.keys(EMPTY) as Array<keyof Filters>).filter((k) => k !== 'sort' && k !== 'q' && filters[k] !== EMPTY[k]).length;

  return (
    <div className="stack">
      <div className="toolbar">
        <label className="sr-only" htmlFor="expense-search">
          Search expenses
        </label>
        <Input id="expense-search" type="search" placeholder="Search expenses…" value={filters.q} onChange={update('q')} />
        <Select aria-label="Sort expenses" value={filters.sort} onChange={update('sort')}>
          <option value="date_desc">Newest first</option>
          <option value="date_asc">Oldest first</option>
          <option value="amount_desc">Highest amount</option>
          <option value="amount_asc">Lowest amount</option>
        </Select>
        <Button variant="secondary" onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
          Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
        </Button>
      </div>

      {showFilters && (
        <div className="filter-panel">
          <Field label="Category">
            {({ id }) => (
              <Select id={id} value={filters.category} onChange={update('category')}>
                <option value="">Any</option>
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {titleCase(c)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Paid by">
            {({ id }) => (
              <Select id={id} value={filters.paidById} onChange={update('paidById')}>
                <option value="">Anyone</option>
                {group.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Includes">
            {({ id }) => (
              <Select id={id} value={filters.participantId} onChange={update('participantId')}>
                <option value="">Anyone</option>
                {group.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="filter-panel__pair">
            <Field label={`Min ${currency}`}>{({ id }) => <Input id={id} inputMode="decimal" value={filters.min} onChange={update('min')} />}</Field>
            <Field label={`Max ${currency}`}>{({ id }) => <Input id={id} inputMode="decimal" value={filters.max} onChange={update('max')} />}</Field>
          </div>
          <Field label="From">{({ id }) => <Input id={id} type="date" value={filters.from} onChange={update('from')} />}</Field>
          <Field label="To">{({ id }) => <Input id={id} type="date" value={filters.to} onChange={update('to')} />}</Field>
          <div className="filter-panel__end">
            <Button
              variant="ghost"
              onClick={() => {
                setFilters(EMPTY);
                setPage(1);
              }}
            >
              Clear filters
            </Button>
          </div>
        </div>
      )}

      {loading && !data && <Skeleton rows={4} label="Loading expenses" />}
      {error && <ErrorState message={error.message} onRetry={reload} />}
      {data && data.expenses.length === 0 && (
        <EmptyState
          title={debouncedQ || activeFilterCount ? 'No matching expenses' : 'No expenses yet'}
          description={debouncedQ || activeFilterCount ? 'Try different search terms or filters.' : 'Add the first expense to start tracking balances.'}
          action={!debouncedQ && !activeFilterCount && onAdd ? <Button onClick={onAdd}>Add expense</Button> : undefined}
        />
      )}
      {data && data.expenses.length > 0 && (
        <div>
          <p className="text-sm muted section-head" aria-live="polite">
            {data.pagination.total} expense{data.pagination.total === 1 ? '' : 's'} · {formatMoney(data.filteredTotalPaise, { currency })} total
          </p>
          <ul className="panel-list">
            {data.expenses.map((e, index) => (
              <li key={e.id}>
                {group.kind === 'TRIP' && (index === 0 || data.expenses[index - 1]?.expenseDate !== e.expenseDate) && (
                  <p className="caption section-head">{formatDate(e.expenseDate)}</p>
                )}
                <Link to={`/app/groups/${group.id}/expenses/${e.id}`} className="list-item list-item--nowrap">
                  <span className="min-w-0">
                    <span className="item-title break-words">{e.description}</span>
                    <span className="item-meta">
                      <time dateTime={e.expenseDate}>{formatRelative(e.expenseDate)}</time>
                      <span>· {e.paidBy.name} paid</span>
                      {e.category && <CategoryBadge category={e.category} />}
                      {e.splitType !== 'EQUAL' && <Badge tone="accent">{SPLIT_SHORT[e.splitType]}</Badge>}
                      {e.foreign && <Badge>{e.foreign.currency}</Badge>}
                      {e.recurringExpenseId && <Badge>Repeating</Badge>}
                      {e.state === 'DRAFT' && <Badge tone="accent">Open bill</Badge>}
                      {e.attachmentCount > 0 && <span title="Receipts">📎 {e.attachmentCount}</span>}
                      {e.commentCount > 0 && <span title="Comments">💬 {e.commentCount}</span>}
                    </span>
                  </span>
                  <Money paise={e.amountPaise} />
                </Link>
              </li>
            ))}
          </ul>
          <PaginationControls page={data.pagination.page} totalPages={data.pagination.totalPages} onChange={setPage} />
        </div>
      )}
    </div>
  );
}
