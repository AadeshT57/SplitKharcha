import { useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { cx } from '../lib/cx';

export function Logo({ to = '/', inverted = false }: { to?: string; inverted?: boolean }) {
  return (
    <Link to={to} className={cx('logo', inverted && 'logo--inverted')}>
      <span aria-hidden="true" className="logo__mark">
        SC
      </span>
      SpendCircle
    </Link>
  );
}

export function SkipLink() {
  return (
    <a href="#main" className="skip-link">
      Skip to main content
    </a>
  );
}

export type NavItem = { to: string; label: string };

export function SideNav({
  items,
  header,
  footer,
  dark = false,
}: {
  items: NavItem[];
  header: ReactNode;
  footer: ReactNode;
  dark?: boolean;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className={cx('sidenav-bar', dark && 'sidenav-bar--dark')}>
        {header}
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls="primary-nav" className="sidenav-toggle">
          {open ? 'Close' : 'Menu'}
        </button>
      </div>
      <aside id="primary-nav" className={cx('sidenav', dark && 'sidenav--dark', open && 'sidenav--open')}>
        <div className="sidenav__header">{header}</div>
        <nav aria-label="Primary" className="sidenav__nav">
          {items.map((item) => (
            <NavLink key={item.to} to={item.to} className="sidenav__link" onClick={() => setOpen(false)}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidenav__footer">{footer}</div>
      </aside>
    </>
  );
}

export function NavFooter({ name, email, onLogout }: { name: string | undefined; email: string | undefined; onLogout: () => void }) {
  return (
    <>
      <p className="sidenav__user truncate">{name}</p>
      <p className="sidenav__email truncate">{email}</p>
      <button type="button" className="btn btn--secondary btn--block" onClick={onLogout}>
        Log out
      </button>
    </>
  );
}
