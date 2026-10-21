import type { ReactNode } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { FullPageSpinner } from '../components/ui';
import { PublicLayout } from '../layouts/PublicLayout';
import { safeNextPath } from '../lib/format';
import type { AppRole, CurrentUser } from '../lib/types';
import { NotFoundPage } from '../pages/public/TokenPages';
import { hadSessionBefore, homeFor, useAuth } from './AuthContext';

// Route guards shape the experience only. Every API endpoint enforces its own authorization.

export function RequireRole({ role, children }: { role: AppRole; children: ReactNode }) {
  const { state } = useAuth();
  const location = useLocation();

  if (state.status === 'loading') return <FullPageSpinner />;
  if (state.status === 'anonymous') {
    if (state.signedOutTo) return <Navigate to={state.signedOutTo} replace />;
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  // The other portal's pages look exactly like unknown URLs, so guessing a path reveals nothing.
  if (state.user.role !== role) {
    return (
      <PublicLayout>
        <NotFoundPage />
      </PublicLayout>
    );
  }
  return <>{children}</>;
}

function destinationFor(user: CurrentUser, nextParam: string | null): string {
  const next = safeNextPath(nextParam);
  const allowed = next && (user.role === 'ADMIN' ? next.startsWith('/admin') : !next.startsWith('/admin'));
  return allowed ? next : homeFor(user);
}

/**
 * Login/register pages: signed-in users go to `?next=` (if it suits their role) or their portal.
 * `showToNewVisitors` renders the page while the session check is pending for browsers that never signed in,
 * so a sleeping API does not hold up the landing page.
 */
export function PublicOnly({ children, showToNewVisitors = false }: { children: ReactNode; showToNewVisitors?: boolean }) {
  const { state } = useAuth();
  const [params] = useSearchParams();
  if (state.status === 'loading') return showToNewVisitors && !hadSessionBefore() ? <>{children}</> : <FullPageSpinner />;
  if (state.status === 'authenticated') return <Navigate to={destinationFor(state.user, params.get('next'))} replace />;
  return <>{children}</>;
}
