import { useLayoutEffect } from 'react';
import { matchPath, useLocation } from 'react-router-dom';

const BRAND = 'SplitKharcha';

// Longer patterns first so /app/groups/:id/report is not titled as the group page.
const TITLES: Array<[string, string]> = [
  ['/login', 'Log in'],
  ['/register', 'Create account'],
  ['/forgot-password', 'Forgot password'],
  ['/reset-password', 'Reset password'],
  ['/verify-email', 'Email verification'],
  ['/privacy', 'Privacy Policy'],
  ['/terms', 'Terms of Use'],
  ['/contact', 'Contact'],
  ['/app/dashboard', 'Dashboard'],
  ['/app/groups/:groupId/expenses/:expenseId', 'Expense'],
  ['/app/groups/:groupId/report', 'Report'],
  ['/app/groups/:groupId', 'Group'],
  ['/app/groups', 'Groups'],
  ['/app/people', 'People'],
  ['/app/bills', 'Bills'],
  ['/app/activity', 'Activity'],
  ['/app/due', 'Due'],
  ['/app/trips', 'Trips'],
  ['/app/household', 'Household'],
  ['/app/home', 'Household'],
  ['/app/profile/security', 'Security'],
  ['/app/profile/notifications', 'Notifications'],
  ['/app/profile/appearance', 'Appearance'],
  ['/app/profile/privacy', 'Privacy'],
  ['/app/profile', 'Account'],
  ['/app/security/sessions', 'Security'],
  ['/invite', 'Invitation'],
  ['/admin/dashboard', 'Overview'],
  ['/admin/users/:userId', 'User'],
  ['/admin/users', 'Users'],
  ['/admin/alerts', 'Security alerts'],
  ['/admin/audit-logs', 'Audit logs'],
  ['/admin/reports', 'Reports'],
  ['/admin/settings', 'Settings'],
  ['/admin/profile/security', 'Security'],
  ['/admin/profile/notifications', 'Notifications'],
  ['/admin/profile/appearance', 'Appearance'],
  ['/admin/profile/privacy', 'Privacy'],
  ['/admin/profile', 'Account'],
  ['/admin/security/sessions', 'My sessions'],
];

function titleFor(pathname: string): string | null {
  if (pathname === '/') return null;
  for (const [path, title] of TITLES) {
    if (matchPath({ path, end: true }, pathname)) return title;
  }
  return 'Page not found';
}

/** Sets the browser tab to "Page · SplitKharcha". The home page keeps the brand on its own. */
export function DocumentTitle() {
  const { pathname } = useLocation();
  const page = titleFor(pathname);

  useLayoutEffect(() => {
    document.title = page ? `${page} · ${BRAND}` : BRAND;
  }, [page]);

  return null;
}

/** Replaces the route title when the page name is only known after data loads. */
// eslint-disable-next-line react-refresh/only-export-components
export function usePageTitle(page: string | null | undefined) {
  useLayoutEffect(() => {
    if (!page) return;
    document.title = `${page} · ${BRAND}`;
  }, [page]);
}
