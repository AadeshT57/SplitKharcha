import { Activity, CalendarClock, LayoutDashboard, MailCheck, Receipt, RefreshCw, UserRound, Users, UsersRound } from 'lucide-react';
import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { usePageTitle } from '../components/DocumentTitle';
import { OfflineBanner } from '../components/OfflineBanner';
import { Button, Card } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { toast } from '../lib/toast';
import { PortalShell, type AccountLink, type NavSection } from './shared';

const SECTIONS: NavSection[] = [
  {
    title: '',
    items: [
      { to: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard, primary: true },
      { to: '/app/groups', label: 'Groups', icon: UsersRound, primary: true },
      { to: '/app/people', label: 'People', icon: Users, primary: true },
      { to: '/app/bills', label: 'Bills', icon: Receipt, primary: true },
      { to: '/app/due', label: 'Due', icon: CalendarClock },
      { to: '/app/activity', label: 'Activity', icon: Activity, group: 'more' },
      { to: '/app/profile', label: 'Profile', icon: UserRound, group: 'more' },
    ],
  },
];

const ACCOUNT_LINKS: AccountLink[] = [{ to: '/app/profile', label: 'Profile', icon: UserRound }];

const ALLOWED_WHILE_UNVERIFIED = ['/app/profile'];

export function CustomerLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const pending = user?.status === 'PENDING_VERIFICATION';
  const blocked = pending && !ALLOWED_WHILE_UNVERIFIED.some((p) => location.pathname.startsWith(p));
  usePageTitle(blocked ? 'Verify your email' : null);

  return (
    <PortalShell
      home="/app/dashboard"
      sections={SECTIONS}
      user={user ? { name: user.name, email: user.email } : null}
      accountLinks={ACCOUNT_LINKS}
      onLogout={() => void logout()}
      banner={<OfflineBanner />}
    >
      {blocked ? <VerifyPending /> : <Outlet />}
    </PortalShell>
  );
}

function VerifyPending() {
  const { user, refresh } = useAuth();
  const [sending, setSending] = useState(false);

  return (
    <Card className="card--centered stack">
      <h1 className="page-title">Verify your email</h1>
      <p className="muted text-sm">
        We sent a verification link to <strong>{user?.email}</strong>. Verify your address to create groups and record expenses.
      </p>
      <div className="row row--center">
        <Button
          loading={sending}
          onClick={async () => {
            setSending(true);
            try {
              const res = await api<{ message: string }>('/auth/resend-verification', { method: 'POST' });
              toast.success(res.message);
            } catch (err) {
              toast.error(errorMessage(err));
            } finally {
              setSending(false);
            }
          }}
        >
          <MailCheck size={16} aria-hidden="true" />
          Resend link
        </Button>
        <Button variant="secondary" onClick={() => void refresh()}>
          <RefreshCw size={16} aria-hidden="true" />
          I’ve verified — refresh
        </Button>
      </div>
    </Card>
  );
}
