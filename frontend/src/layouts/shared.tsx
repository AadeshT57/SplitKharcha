import { ChevronDown, LogOut, Menu, Monitor, Moon, PanelLeftClose, PanelLeftOpen, Sun, X, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { cx } from '../lib/cx';
import { type ThemeChoice, setThemeChoice, useThemeChoice } from '../lib/theme';

export function LogoMark() {
  return (
    <svg aria-hidden="true" className="logo__mark" viewBox="0 0 32 32" fill="none">
      <rect width="32" height="32" rx="8" fill="#121212" />
      <circle cx="13" cy="16" r="6.5" stroke="#CCFF00" strokeWidth="2" />
      <circle cx="19" cy="16" r="6.5" stroke="#FFFFFF" strokeWidth="2" />
    </svg>
  );
}

export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="logo">
      <LogoMark />
      <span className="logo__text">SplitKharcha</span>
    </Link>
  );
}

/** In-page link handler: scrolls to and focuses the target without adding `#id` to the address bar. */
// eslint-disable-next-line react-refresh/only-export-components
export function scrollToSection(event: MouseEvent<HTMLAnchorElement>, id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  event.preventDefault();
  target.scrollIntoView({ block: 'start' });
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
}

export function SkipLink() {
  return (
    <a href="#main" className="skip-link" onClick={(e) => scrollToSection(e, 'main')}>
      Skip to main content
    </a>
  );
}

export type NavItem = { to: string; label: string; icon: LucideIcon };
export type NavSection = { title: string; items: NavItem[] };
export type AccountLink = { to: string; label: string; icon: LucideIcon };

const DESKTOP_QUERY = '(min-width: 1024px)';
const COLLAPSED_KEY = 'sk-sidebar-collapsed';

function useIsDesktop() {
  const [desktop, setDesktop] = useState(() => window.matchMedia(DESKTOP_QUERY).matches);
  useEffect(() => {
    const media = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => setDesktop(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  return desktop;
}

function readCollapsed() {
  try {
    return localStorage.getItem(COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

/** Closes a popover on outside click or Escape. */
function useDismiss(open: boolean, close: () => void, ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close, ref]);
}

export function PortalShell({
  variant = 'customer',
  home,
  tag,
  sections,
  user,
  accountLinks,
  onLogout,
  banner,
  children,
}: {
  variant?: 'customer' | 'admin';
  home: string;
  tag?: string;
  sections: NavSection[];
  user: { name: string; email: string } | null;
  accountLinks: AccountLink[];
  onLogout: () => void;
  banner?: ReactNode;
  children: ReactNode;
}) {
  const desktop = useIsDesktop();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  // The mobile drawer belongs to the page it was opened on, so navigating closes it.
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const mainRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();
  const drawerOpen = !desktop && drawerPath === pathname;

  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerPath(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const toggle = () => {
    if (desktop) {
      setCollapsed((c) => {
        try {
          localStorage.setItem(COLLAPSED_KEY, c ? '0' : '1');
        } catch {
          // Storage unavailable: the preference lasts for this page view only.
        }
        return !c;
      });
    } else {
      setDrawerPath(drawerOpen ? null : pathname);
    }
  };

  const expanded = desktop ? !collapsed : drawerOpen;
  const ToggleIcon = desktop ? (collapsed ? PanelLeftOpen : PanelLeftClose) : drawerOpen ? X : Menu;
  const isCollapsed = desktop && collapsed;

  return (
    <div className={cx('portal', `portal--${variant}`, isCollapsed && 'portal--collapsed', drawerOpen && 'portal--drawer-open')}>
      <SkipLink />
      <header className="portal-header">
        <button
          type="button"
          className="icon-btn portal-header__toggle"
          onClick={toggle}
          aria-expanded={expanded}
          aria-controls="primary-nav"
          aria-label={expanded ? 'Collapse navigation' : 'Expand navigation'}
          title={expanded ? 'Collapse navigation' : 'Expand navigation'}
        >
          <ToggleIcon size={20} aria-hidden="true" />
        </button>
        <div className="portal-header__brand">
          <Logo to={home} />
          {tag && <span className="portal-header__tag">{tag}</span>}
        </div>
        <div className="portal-header__actions">
          <ThemeToggle />
          {user && <UserMenu user={user} links={accountLinks} onLogout={onLogout} />}
        </div>
      </header>

      <aside id="primary-nav" className="portal-sidebar" aria-label="Sidebar">
        <nav aria-label="Primary" className="portal-nav">
          {sections.map((section) => (
            <div key={section.title} className="portal-nav__section">
              <p className="portal-nav__heading">{section.title}</p>
              <ul className="portal-nav__list">
                {section.items.map(({ to, label, icon: Icon }) => (
                  <li key={to}>
                    <NavLink to={to} className="portal-nav__link" title={isCollapsed ? label : undefined}>
                      <Icon size={18} aria-hidden="true" className="portal-nav__icon" />
                      <span className="portal-nav__label">{label}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
        <p className="portal-sidebar__footer">© SplitKharcha</p>
      </aside>

      {drawerOpen && <div className="portal-backdrop" onClick={() => setDrawerPath(null)} aria-hidden="true" />}

      <main id="main" ref={mainRef} className="portal-main" tabIndex={-1}>
        {banner}
        <div className="container">{children}</div>
      </main>
    </div>
  );
}

const THEME_ORDER: ThemeChoice[] = ['light', 'dark', 'system'];
const THEME_META: Record<ThemeChoice, { icon: LucideIcon; label: string }> = {
  light: { icon: Sun, label: 'Light theme' },
  dark: { icon: Moon, label: 'Dark theme' },
  system: { icon: Monitor, label: 'System theme' },
};

export function ThemeToggle() {
  const choice = useThemeChoice();
  const next = THEME_ORDER[(THEME_ORDER.indexOf(choice) + 1) % THEME_ORDER.length] ?? 'system';
  const { icon: Icon, label } = THEME_META[choice];
  return (
    <button
      type="button"
      className="icon-btn"
      onClick={() => setThemeChoice(next)}
      aria-label={`${label}. Switch to ${THEME_META[next].label.toLowerCase()}`}
      title={`${label} — click for ${THEME_META[next].label.toLowerCase()}`}
    >
      <Icon size={18} aria-hidden="true" />
    </button>
  );
}

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}` : (parts[0] ?? '?').slice(0, 2);
  return letters.toUpperCase();
}

function UserMenu({ user, links, onLogout }: { user: { name: string; email: string }; links: AccountLink[]; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, ref);

  return (
    <div className="user-menu" ref={ref}>
      <button type="button" className="user-menu__trigger" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={panelId} aria-haspopup="true">
        <span className="avatar" aria-hidden="true">
          {initials(user.name)}
        </span>
        <span className="user-menu__identity">
          <span className="user-menu__name truncate">{user.name}</span>
          <span className="user-menu__email truncate">{user.email}</span>
        </span>
        <ChevronDown size={16} aria-hidden="true" className={cx('user-menu__chevron', open && 'user-menu__chevron--open')} />
      </button>
      {open && (
        <div id={panelId} className="user-menu__panel">
          <div className="user-menu__header">
            <p className="user-menu__name truncate">{user.name}</p>
            <p className="user-menu__email truncate">{user.email}</p>
          </div>
          <ul className="user-menu__list">
            {links.map(({ to, label, icon: Icon }) => (
              <li key={to}>
                <Link to={to} className="user-menu__item" onClick={close}>
                  <Icon size={16} aria-hidden="true" />
                  {label}
                </Link>
              </li>
            ))}
          </ul>
          <div className="user-menu__footer">
            <button
              type="button"
              className="user-menu__item user-menu__item--danger"
              onClick={() => {
                close();
                onLogout();
              }}
            >
              <LogOut size={16} aria-hidden="true" />
              Log out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
