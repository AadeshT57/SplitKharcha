import { Link, Outlet } from 'react-router-dom';
import { homeFor, useAuth } from '../auth/AuthContext';
import { ThemePicker } from '../components/ThemePicker';
import { useApi } from '../lib/useApi';
import { Logo, SkipLink } from './shared';

export function PublicLayout() {
  const { user } = useAuth();
  const { data: settings } = useApi<{ registrationEnabled: boolean; announcement: string }>('/public/settings');

  return (
    <div className="public-shell">
      <SkipLink />
      {settings?.announcement && (
        <div role="status" className="announcement">
          {settings.announcement}
        </div>
      )}
      <header className="site-header">
        <div className="site-header__inner">
          <Logo />
          <nav aria-label="Account" className="site-header__nav">
            {user ? (
              <Link to={homeFor(user)} className="btn btn--primary">
                Open {user.role === 'ADMIN' ? 'admin portal' : 'dashboard'}
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn btn--ghost">
                  Log in
                </Link>
                {settings?.registrationEnabled !== false && (
                  <Link to="/register" className="btn btn--primary">
                    Create account
                  </Link>
                )}
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="main" className="public-main">
        <Outlet />
      </main>
      <footer className="site-footer">
        <p>SpendCircle records shared expenses and repayments. It never moves money between bank accounts.</p>
        <ThemePicker compact />
      </footer>
    </div>
  );
}

export function AuthCard({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1 className="auth-card__title">{title}</h1>
        {subtitle && <p className="auth-card__subtitle">{subtitle}</p>}
        <div className="auth-card__body">{children}</div>
      </div>
    </div>
  );
}
