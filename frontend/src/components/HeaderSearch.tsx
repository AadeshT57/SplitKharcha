import { Search } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { CustomerDashboard, GroupSummary } from '../lib/types';
import { useApi } from '../lib/useApi';
import { Input } from './ui';

export function HeaderSearch() {
  const navigate = useNavigate();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const groups = useApi<{ groups: GroupSummary[] }>(ready ? '/groups?status=active' : null);
  const dash = useApi<CustomerDashboard>(ready ? '/dashboard' : null);
  const needle = query.trim().toLowerCase();
  const groupHits = (groups.data?.groups ?? []).filter((g) => g.name.toLowerCase().includes(needle)).slice(0, 5);
  const expenseHits = (dash.data?.recentExpenses ?? []).filter((e) => e.description.toLowerCase().includes(needle) || e.groupName.toLowerCase().includes(needle)).slice(0, 5);
  const show = open && needle.length >= 2;

  useEffect(() => {
    if (!show) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [show]);

  return (
    <div className="header-search">
      <label className="sr-only" htmlFor="app-search">
        Search groups and expenses
      </label>
      <Search size={16} aria-hidden="true" className="header-search__icon" />
      <Input
        id="app-search"
        className="header-search__input"
        type="search"
        placeholder="Search groups and expenses"
        value={query}
        role="combobox"
        aria-expanded={show}
        aria-controls={listId}
        aria-autocomplete="list"
        onFocus={() => {
          setReady(true);
          setOpen(true);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
      />
      {show && (
        <div id={listId} className="header-search__panel" role="listbox">
          {groupHits.length === 0 && expenseHits.length === 0 && <p className="header-search__empty">No matches</p>}
          {groupHits.map((g) => (
            <button
              key={g.id}
              type="button"
              role="option"
              className="header-search__hit"
              onClick={() => {
                setQuery('');
                setOpen(false);
                navigate(`/app/groups/${g.id}`);
              }}
            >
              <span className="strong">{g.name}</span>
              <span className="caption">Group</span>
            </button>
          ))}
          {expenseHits.map((e) => (
            <button
              key={e.id}
              type="button"
              role="option"
              className="header-search__hit"
              onClick={() => {
                setQuery('');
                setOpen(false);
                navigate(`/app/groups/${e.groupId}/expenses/${e.id}`);
              }}
            >
              <span className="strong">{e.description}</span>
              <span className="caption">{e.groupName}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
