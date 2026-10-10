import { Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { Logo, NavFooter, SideNav, SkipLink } from './shared';

const NAV = [
  { to: '/admin/dashboard', label: 'Overview' },
  { to: '/admin/users', label: 'Users' },
  { to: '/admin/alerts', label: 'Security alerts' },
  { to: '/admin/audit-logs', label: 'Audit logs' },
  { to: '/admin/reports', label: 'Reports' },
  { to: '/admin/settings', label: 'Settings' },
  { to: '/admin/profile', label: 'My account' },
  { to: '/admin/security/sessions', label: 'My sessions' },
];

export function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="app-shell app-shell--admin">
      <SkipLink />
      <SideNav
        dark
        items={NAV}
        header={
          <div>
            <Logo to="/admin/dashboard" inverted />
            <p className="sidenav__tag">Admin portal</p>
          </div>
        }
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
        <div className="container">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
