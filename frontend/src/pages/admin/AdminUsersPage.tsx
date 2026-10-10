import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, EmptyState, ErrorState, Input, PageHeader, PaginationControls, Select, Spinner } from '../../components/ui';
import { toQuery } from '../../lib/api';
import { formatDate, formatDateTime, titleCase } from '../../lib/format';
import type { AdminUser, Pagination } from '../../lib/types';
import { useApi } from '../../lib/useApi';
import { statusTone } from './adminUtils';

export function AdminUsersPage() {
  const [q, setQ] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');
  const [status, setStatus] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedQ(q);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const { data, error, loading, reload } = useApi<{ users: AdminUser[]; pagination: Pagination }>(
    `/admin/users${toQuery({ q: debouncedQ, status, role, page, pageSize: 25 })}`,
  );

  return (
    <>
      <PageHeader title="Users" description="Search accounts and manage their status. Passwords and tokens are never visible here." />
      <div className="stack">
        <div className="toolbar">
          <label htmlFor="user-search" className="sr-only">
            Search by name or email
          </label>
          <Input id="user-search" type="search" placeholder="Search by name or email…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            <option value="ACTIVE">Active</option>
            <option value="PENDING_VERIFICATION">Pending verification</option>
            <option value="SUSPENDED">Suspended</option>
            <option value="DISABLED">Disabled</option>
          </Select>
          <Select
            aria-label="Filter by role"
            className="control--small"
            value={role}
            onChange={(e) => {
              setRole(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All roles</option>
            <option value="CUSTOMER">Customers</option>
            <option value="ADMIN">Admins</option>
          </Select>
        </div>

        {loading && !data && <Spinner label="Loading users…" />}
        {error && <ErrorState message={error.message} onRetry={reload} />}
        {data && data.users.length === 0 && <EmptyState title="No users found" description="Try a different search or filter." />}
        {data && data.users.length > 0 && (
          <div>
            <div className="table-wrap">
              <table className="table table--wide table--hover">
                <caption className="sr-only">Users</caption>
                <thead>
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col">Role</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="num-cell">
                      Groups
                    </th>
                    <th scope="col">Joined</th>
                    <th scope="col">Last login</th>
                  </tr>
                </thead>
                <tbody>
                  {data.users.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <Link to={`/admin/users/${u.id}`} className="link">
                          {u.name}
                        </Link>
                        <span className="caption">{u.email}</span>
                      </td>
                      <td>{titleCase(u.role)}</td>
                      <td>
                        <Badge tone={statusTone(u.status)}>{titleCase(u.status)}</Badge>
                      </td>
                      <td className="num-cell">{u.groupCount ?? 0}</td>
                      <td>{formatDate(u.createdAt)}</td>
                      <td>{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="table-footnote">{data.pagination.total} users</p>
            <PaginationControls page={data.pagination.page} totalPages={data.pagination.totalPages} onChange={setPage} />
          </div>
        )}
      </div>
    </>
  );
}
