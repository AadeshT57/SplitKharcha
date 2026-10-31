import { LayoutDashboard, LogIn, Megaphone, Menu, UserPlus, X } from 'lucide-react';
import { useState, type MouseEvent } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { homeFor, useAuth } from '../auth/AuthContext';
import { ThemePicker } from '../components/ThemePicker';
import { useApi } from '../lib/useApi';
import { Logo, SkipLink, ThemeToggle, scrollToSection } from './shared';

const SECTION_LINKS = [
  { id: 'features', label: 'Features' },
  { id: 'professionals', label: 'For professionals' },
  { id: 'how-it-works', label: 'How it works' },
  { id: 'privacy', label: 'Privacy' },
  { id: 'faq', label: 'FAQ' },
];

const PRODUCT_LINKS = SECTION_LINKS.filter((l) => l.id !== 'privacy');

/** Landing-page section link: scrolls in place on the landing page, otherwise opens it and scrolls there. */
function SectionLink({ id, label, onLanding, onNavigate }: { id: string; label: string; onLanding: boolean; onNavigate?: () => void }) {
  if (onLanding) {
    return (
      <a
        href={`#${id}`}
        onClick={(e: MouseEvent<HTMLAnchorElement>) => {
          scrollToSection(e, id);
          onNavigate?.();
        }}
      >
        {label}
      </a>
    );
  }
  return (
    <Link to="/" state={{ section: id }} onClick={onNavigate}>
      {label}
    </Link>
  );
}

export function PublicLayout({ children }: { children?: React.ReactNode }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const { data: settings } = useApi<{ registrationEnabled: boolean; announcement: string }>('/public/settings');
  const onLanding = pathname === '/';
  const canRegister = settings?.registrationEnabled !== false;
  const [menuOpen, setMenuOpen] = useState(false);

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
                <SectionLink key={l.id} {...l} onLanding />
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
            {onLanding && (
              <button
                type="button"
                className="btn btn--ghost site-header__menu-toggle"
                aria-expanded={menuOpen}
                aria-controls="site-menu"
                aria-label={menuOpen ? 'Close menu' : 'Open menu'}
                onClick={() => setMenuOpen((v) => !v)}
              >
                {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
              </button>
            )}
          </nav>
        </div>
        {onLanding && menuOpen && (
          <nav id="site-menu" aria-label="Page sections" className="site-header__menu">
            {SECTION_LINKS.map((l) => (
              <SectionLink key={l.id} {...l} onLanding onNavigate={() => setMenuOpen(false)} />
            ))}
          </nav>
        )}
      </header>
      <main id="main" className="public-main">
        {children ?? <Outlet context={{ canRegister }} />}
      </main>
      <footer className="site-footer">
        <div className="site-footer__inner">
          <div className="site-footer__brand">
            <Logo />
            <p>SplitKharcha records shared expenses and repayments. It never moves money between bank accounts.</p>
            <div className="site-footer__theme">
              <p>Theme</p>
              <ThemePicker compact />
            </div>
          </div>
          <nav aria-label="Product" className="site-footer__col">
            <h2>Product</h2>
            <ul>
              {PRODUCT_LINKS.map((l) => (
                <li key={l.id}>
                  <SectionLink {...l} onLanding={onLanding} />
                </li>
              ))}
            </ul>
          </nav>
          <nav aria-label="Account" className="site-footer__col">
            <h2>Account</h2>
            <ul>
              <li>
                <Link to="/login">Log in</Link>
              </li>
              {canRegister && (
                <li>
                  <Link to="/register">Create account</Link>
                </li>
              )}
              <li>
                <Link to="/forgot-password">Reset password</Link>
              </li>
            </ul>
          </nav>
          <nav aria-label="Legal" className="site-footer__col">
            <h2>Legal</h2>
            <ul>
              <li>
                <Link to="/privacy">Privacy Policy</Link>
              </li>
              <li>
                <Link to="/terms">Terms of Use</Link>
              </li>
              <li>
                <Link to="/contact">Contact</Link>
              </li>
            </ul>
          </nav>
        </div>
        <div className="site-footer__bottom">
          <p>© {new Date().getFullYear()} SplitKharcha. All rights reserved.</p>
          <p>Made in India</p>
        </div>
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
