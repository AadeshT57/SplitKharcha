import type { ReactNode } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { FullPageSpinner } from '../components/ui';
import { safeNextPath } from '../lib/format';
import type { AppRole, CurrentUser } from '../lib/types';
import { homeFor, useAuth } from './AuthContext';

// Route guards shape the experience only. Every API endpoint enforces its own authorization.

export function RequireRole({ role, children }: { role: AppRole; children: ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === 'loading') return <FullPageSpinner />;
  if (state.status === 'anonymous') {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (state.user.role !== role) return <Navigate to={homeFor(state.user)} replace />;
  return <>{children}</>;
}

function destinationFor(user: CurrentUser, nextParam: string | null): string {
  const next = safeNextPath(nextParam);
  const allowed = next && (user.role === 'ADMIN' ? next.startsWith('/admin') : !next.startsWith('/admin'));
  return allowed ? next : homeFor(user);
}

/** Login/register pages: signed-in users go to `?next=` (if it suits their role) or their portal. */
export function PublicOnly({ children }: { children: ReactNode }) {
  const { state } = useAuth();
  const [params] = useSearchParams();
  if (state.status === 'loading') return <FullPageSpinner />;
  if (state.status === 'authenticated') return <Navigate to={destinationFor(state.user, params.get('next'))} replace />;
  return <>{children}</>;
}
