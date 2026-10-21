import { LayoutDashboard, LogIn, Megaphone, UserPlus } from 'lucide-react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { homeFor, useAuth } from '../auth/AuthContext';
import { ThemePicker } from '../components/ThemePicker';
import { useApi } from '../lib/useApi';
import { Logo, SkipLink, ThemeToggle, scrollToSection } from './shared';

const SECTION_LINKS = [
  { href: '#features', label: 'Features' },
  { href: '#how-it-works', label: 'How it works' },
  { href: '#security', label: 'Security' },
];

export function PublicLayout({ children }: { children?: React.ReactNode }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { data: settings } = useApi<{ registrationEnabled: boolean; announcement: string }>('/public/settings');
  const onLanding = pathname === '/';
  const canRegister = settings?.registrationEnabled !== false;

  return (
    <div className="public-shell">
      <SkipLink />
      {settings?.announcement && (
        <div role="status" className="announcement">
          <Megaphone size={16} aria-hidden="true" />
          {settings.announcement}
        </div>
      )}
      <header className="site-header">
        <div className="site-header__inner">
          <Logo />
          {onLanding && (
            <nav aria-label="Page sections" className="site-header__sections">
              {SECTION_LINKS.map((l) => (
                <a key={l.href} href={l.href} onClick={(e) => scrollToSection(e, l.href.slice(1))}>
                  {l.label}
                </a>
              ))}
            </nav>
          )}
          <nav aria-label="Account" className="site-header__nav">
            <ThemeToggle />
            {user ? (
              <Link to={homeFor(user)} className="btn btn--primary">
                <LayoutDashboard size={16} aria-hidden="true" />
                <span className="site-header__wide-only">Open </span>
                {user.role === 'ADMIN' ? 'Admin portal' : 'Dashboard'}
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn btn--ghost">
                  <LogIn size={16} aria-hidden="true" />
                  Log in
                </Link>
                {canRegister && (
                  <Link to="/register" className="btn btn--primary site-header__cta">
                    <UserPlus size={16} aria-hidden="true" />
                    Create account
                  </Link>
                )}
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="main" className="public-main">
        {children ?? <Outlet context={{ canRegister }} />}
      </main>
      <footer className="site-footer">
        <div className="site-footer__inner">
          <div className="site-footer__brand">
            <Logo />
            <p>SplitKharcha records shared expenses and repayments. It never moves money between bank accounts.</p>
          </div>
          <div className="site-footer__links">
            <Link to="/login">Log in</Link>
            {canRegister && <Link to="/register">Create account</Link>}
            <Link to="/forgot-password">Forgot password</Link>
            <Link to="/privacy">Privacy Policy</Link>
            <Link to="/terms">Terms of Use</Link>
          </div>
          <ThemePicker compact />
        </div>
        <p className="site-footer__legal">© {new Date().getFullYear()} SplitKharcha. All rights reserved.</p>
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
