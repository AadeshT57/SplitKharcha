import { BarChart3, FileClock, KeyRound, LayoutDashboard, Settings, ShieldAlert, UserCog, Users } from 'lucide-react';
import { Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { PortalShell, type AccountLink, type NavSection } from './shared';

const SECTIONS: NavSection[] = [
  {
    title: 'Administration',
    items: [
      { to: '/admin/dashboard', label: 'Overview', icon: LayoutDashboard },
      { to: '/admin/users', label: 'Users', icon: Users },
      { to: '/admin/alerts', label: 'Security alerts', icon: ShieldAlert },
      { to: '/admin/audit-logs', label: 'Audit logs', icon: FileClock },
      { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
      { to: '/admin/settings', label: 'Settings', icon: Settings },
    ],
  },
  {
    title: 'Account',
    items: [
      { to: '/admin/profile', label: 'My account', icon: UserCog },
      { to: '/admin/security/sessions', label: 'My sessions', icon: KeyRound },
    ],
  },
];

const ACCOUNT_LINKS: AccountLink[] = [
  { to: '/admin/profile', label: 'My account', icon: UserCog },
  { to: '/admin/security/sessions', label: 'My sessions', icon: KeyRound },
];

export function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <PortalShell
      variant="admin"
      home="/admin/dashboard"
      tag="Admin portal"
      sections={SECTIONS}
      user={user ? { name: user.name, email: user.email } : null}
      accountLinks={ACCOUNT_LINKS}
      onLogout={async () => {
        await logout();
        navigate('/login', { replace: true });
      }}
    >
      <Outlet />
    </PortalShell>
  );
}
