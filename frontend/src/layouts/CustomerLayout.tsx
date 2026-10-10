import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { OfflineBanner } from '../components/OfflineBanner';
import { Alert, Button, Card } from '../components/ui';
import { api, errorMessage } from '../lib/api';
import { Logo, NavFooter, SideNav, SkipLink } from './shared';

const NAV = [
  { to: '/app/dashboard', label: 'Dashboard' },
  { to: '/app/groups', label: 'Groups' },
  { to: '/app/profile', label: 'Profile' },
  { to: '/app/security/sessions', label: 'Sessions & security' },
];

const ALLOWED_WHILE_UNVERIFIED = ['/app/profile', '/app/security/sessions'];

export function CustomerLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const pending = user?.status === 'PENDING_VERIFICATION';
  const blocked = pending && !ALLOWED_WHILE_UNVERIFIED.some((p) => location.pathname.startsWith(p));

  return (
    <div className="app-shell">
      <SkipLink />
      <SideNav
        items={NAV}
        header={<Logo to="/app/dashboard" />}
        footer={
          <NavFooter
            name={user?.name}
            email={user?.email}
            onLogout={async () => {
              await logout();
              navigate('/login', { replace: true });
            }}
          />
        }
      />
      <main id="main" className="app-main">
        <OfflineBanner />
        <div className="container">{blocked ? <VerifyPending /> : <Outlet />}</div>
      </main>
    </div>
  );
}

function VerifyPending() {
  const { user, refresh } = useAuth();
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  return (
    <Card className="card--centered stack">
      <h1 className="page-title">Verify your email</h1>
      <p className="muted text-sm">
        We sent a verification link to <strong>{user?.email}</strong>. Verify your address to create groups and record expenses.
      </p>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
      <div className="row row--center">
        <Button
          loading={sending}
          onClick={async () => {
            setSending(true);
            try {
              const res = await api<{ message: string }>('/auth/resend-verification', { method: 'POST' });
              setMessage({ tone: 'success', text: res.message });
            } catch (err) {
              setMessage({ tone: 'error', text: errorMessage(err) });
            } finally {
              setSending(false);
            }
          }}
        >
          Resend link
        </Button>
        <Button variant="secondary" onClick={() => void refresh()}>
          I’ve verified — refresh
        </Button>
      </div>
    </Card>
  );
}
