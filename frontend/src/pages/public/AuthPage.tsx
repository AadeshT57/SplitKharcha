import {
  BellRing,
  Calculator,
  Check,
  LogIn,
  ReceiptText,
  ShieldCheck,
  UserPlus,
  UsersRound,
  UtensilsCrossed,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { RevealText } from '../../components/RevealText';
import { Logo, ThemeToggle } from '../../layouts/shared';
import { cx } from '../../lib/cx';
import { useApi } from '../../lib/useApi';
import { GoogleSecondStep, LoginForm } from './LoginPage';
import { RegisterForm } from './RegisterPage';

type Mode = 'login' | 'register';

const MODES: Record<Mode, { path: string; tab: string; icon: LucideIcon; Form: () => React.ReactNode }> = {
  login: { path: '/login', tab: 'Log in', icon: LogIn, Form: LoginForm },
  register: { path: '/register', tab: 'Create account', icon: UserPlus, Form: RegisterForm },
};
const ORDER: Mode[] = ['login', 'register'];
const EXIT_MS = 320;
const EASE = 'cubic-bezier(0.65, 0, 0.35, 1)';

const ASIDE: Record<Mode, { eyebrow: string; headline: Array<{ text: string; className?: string }>; highlights: Array<{ icon: LucideIcon; text: string }> }> = {
  login: {
    eyebrow: 'Welcome back',
    headline: [{ text: 'Your group’s ledger is' }, { text: 'right where you left it.', className: 'auth-aside__accent' }],
    highlights: [
      { icon: Wallet, text: 'See who owes whom across every group at a glance.' },
      { icon: ReceiptText, text: 'Pick up expenses and repayments where you left off.' },
      { icon: BellRing, text: 'Catch up on reminders and recurring bills.' },
    ],
  },
  register: {
    eyebrow: 'SplitKharcha',
    headline: [{ text: 'Split the bill,' }, { text: 'not the friendship.', className: 'auth-aside__accent' }],
    highlights: [
      { icon: UsersRound, text: 'One shared ledger for every trip, flat or event.' },
      { icon: Calculator, text: 'Split equally, by exact amounts, percentages or shares.' },
      { icon: ShieldCheck, text: 'Only group members can see a group’s expenses and payments.' },
    ],
  },
};

/** Scene geometry, in px: the bill sits on the left and a curve runs from it to each friend's chip. */
const BILL_EDGE = { x: 172, y: 98 };
const CHIP_X = 232;
const FRIENDS = [
  { name: 'Aarav', cat: 'travel', y: 23, fan: 0 },
  { name: 'Riya', cat: 'dining', y: 73, fan: 14 },
  { name: 'Priya', cat: 'subscriptions', y: 123, fan: 14 },
  { name: 'Sameer', cat: 'housing', y: 173, fan: 0 },
];
const curve = (y: number) => `M${BILL_EDGE.x} ${BILL_EDGE.y} C${BILL_EDGE.x + 40} ${BILL_EDGE.y} ${CHIP_X - 40} ${y} ${CHIP_X} ${y}`;

const SCENE_COPY: Record<Mode, { before: string; after: string }> = {
  register: { before: 'Splitting…', after: '₹600 each · 4 ways' },
  login: { before: 'Settling up…', after: 'All settled up' },
};
const COINS_PER_PATH = [0, 1, 2];

/**
 * Money flows continuously: out to each friend on Create account, back to the bill on Log in.
 * On each mode change the chips, bill segments and status play a short staggered sequence, then hold.
 */
function SplitScene({ mode }: { mode: Mode }) {
  const copy = SCENE_COPY[mode];
  return (
    <div aria-hidden="true" className={`split-scene split-scene--${mode}`}>
      <svg className="split-scene__lines" viewBox="0 0 400 196" fill="none">
        {FRIENDS.map((f) => (
          <path key={f.name} d={curve(f.y)} />
        ))}
      </svg>
      {FRIENDS.flatMap((f, i) =>
        COINS_PER_PATH.map((k) => (
          <span key={`${f.name}-${k}`} className="split-scene__coin" style={{ offsetPath: `path('${curve(f.y)}')`, '--i': i, '--k': k } as CSSProperties}>
            ₹
          </span>
        )),
      )}

      <div className="split-scene__bill">
        <div className="split-scene__bill-head">
          <span className="split-scene__bill-icon">
            <UtensilsCrossed size={14} />
          </span>
          Dinner · Goa trip
        </div>
        <p className="split-scene__bill-amount">₹2,400</p>
        <p className="split-scene__bill-meta">Paid by you</p>
        <div className="split-scene__segments">
          {FRIENDS.map((f, i) => (
            <span key={f.name} style={{ '--i': i } as CSSProperties} />
          ))}
        </div>
        <div key={mode} className="split-scene__status">
          <span className="split-scene__status-before">{copy.before}</span>
          <span className="split-scene__status-after">
            {mode === 'login' && <Check size={12} strokeWidth={3} />}
            {copy.after}
          </span>
        </div>
      </div>

      {FRIENDS.map((f, i) => (
        <div
          key={f.name}
          className="split-scene__chip"
          style={{ top: f.y - 19, left: CHIP_X, '--i': i, '--fan': `${f.fan}px`, '--cat': `var(--cat-${f.cat})` } as CSSProperties}
        >
          <span className="split-scene__avatar">{f.name[0]}</span>
          <span className="split-scene__name">{f.name}</span>
          <span key={mode} className="split-scene__amount">
            <span className="split-scene__owes">owes ₹600</span>
            <span className="split-scene__paid">
              <Check size={12} strokeWidth={3} /> settled
            </span>
          </span>
        </div>
      ))}
    </div>
  );
}

/** Tracks an element's height so the card can glide between forms of different lengths. */
function useHeight(ref: RefObject<HTMLDivElement | null>, key: string) {
  const [height, setHeight] = useState<number>();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, key]);
  return height;
}

function Aside({ mode }: { mode: Mode }) {
  const copy = ASIDE[mode];
  return (
    <aside className={cx('auth-aside', mode === 'register' && 'auth-aside--shifted')}>
      <div aria-hidden="true" className="auth-aside__dots" />
      <div aria-hidden="true" className="auth-aside__orb auth-aside__orb--a">
        <span />
      </div>
      <div aria-hidden="true" className="auth-aside__orb auth-aside__orb--b">
        <span />
      </div>

      <Logo />

      <div className="auth-aside__copy" style={{ '--dir': mode === 'register' ? 1 : -1 } as CSSProperties}>
        <div key={`head-${mode}`}>
          <p className="auth-aside__eyebrow reveal-word" style={{ '--i': 0 } as CSSProperties}>
            {copy.eyebrow}
          </p>
          <h2 className="auth-aside__headline">
            <RevealText parts={copy.headline} />
          </h2>
        </div>
        <SplitScene mode={mode} />
        <ul key={`list-${mode}`} className="auth-aside__list auth-enter">
          {copy.highlights.map(({ icon: Icon, text }) => (
            <li key={text}>
              <span className="auth-aside__icon">
                <Icon size={16} aria-hidden="true" />
              </span>
              {text}
            </li>
          ))}
        </ul>
      </div>

      <p className="auth-aside__note">SplitKharcha records shared expenses and repayments. It never moves money between bank accounts.</p>
    </aside>
  );
}

/** Log in and Create account share one card, so switching tabs animates instead of loading a new page. */
export function AuthPage() {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { data: settings } = useApi<{ registrationEnabled: boolean }>('/public/settings');
  const mode: Mode = pathname === '/register' ? 'register' : 'login';
  const googleStep = params.get('mfa') === 'google';
  const canRegister = settings?.registrationEnabled !== false || mode === 'register';
  const tabRefs = useRef<Partial<Record<Mode, HTMLButtonElement | null>>>({});
  const panelRef = useRef<HTMLDivElement>(null);

  // The outgoing form stays mounted briefly so it can animate out while the new one animates in.
  const [shown, setShown] = useState<Mode>(mode);
  const [leaving, setLeaving] = useState<Mode | null>(null);
  if (shown !== mode) {
    setLeaving(shown);
    setShown(mode);
  }
  useEffect(() => {
    if (!leaving) return undefined;
    const t = window.setTimeout(() => setLeaving(null), EXIT_MS);
    return () => window.clearTimeout(t);
  }, [leaving]);

  const height = useHeight(panelRef, `${shown}-${googleStep}`);
  const toRegister = mode === 'register';

  function select(next: Mode) {
    if (next === mode) return;
    navigate({ pathname: MODES[next].path, search }, { replace: true, state });
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const next = ORDER[(ORDER.indexOf(mode) + 1) % ORDER.length]!;
    select(next);
    tabRefs.current[next]?.focus();
  }

  // The leading edge moves first and the trailing edge follows, so the pill stretches like liquid.
  const indicatorStyle: CSSProperties = {
    left: toRegister ? '50%' : '0.25rem',
    right: toRegister ? '0.25rem' : '50%',
    transition: toRegister ? `right 0.38s ${EASE}, left 0.38s ${EASE} 0.12s` : `left 0.38s ${EASE}, right 0.38s ${EASE} 0.12s`,
  };

  return (
    <div className="auth-screen">
      <Aside mode={mode} />

      <main id="main" className="auth-main">
        <div className="auth-main__toggle">
          <ThemeToggle />
        </div>
        <div className="auth-main__inner">
          <div className="auth-main__logo">
            <Logo />
          </div>

          {googleStep ? (
            <GoogleSecondStep />
          ) : (
            <>
              {canRegister && (
                <div role="tablist" aria-label="Account access" onKeyDown={onKeyDown} className="auth-tabs">
                  <span aria-hidden="true" style={indicatorStyle} className="auth-tabs__pill" />
                  {ORDER.map((key) => {
                    const { tab, icon: Icon } = MODES[key];
                    const selected = key === mode;
                    return (
                      <button
                        key={key}
                        ref={(el) => {
                          tabRefs.current[key] = el;
                        }}
                        type="button"
                        role="tab"
                        id={`auth-tab-${key}`}
                        aria-selected={selected}
                        aria-controls="auth-panel"
                        tabIndex={selected ? 0 : -1}
                        onClick={() => select(key)}
                        className={cx('auth-tabs__tab', selected && 'is-selected')}
                      >
                        <Icon key={String(selected)} size={16} aria-hidden="true" className={cx(selected && 'auth-pop')} />
                        {tab}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="auth-panels" style={{ '--dir': toRegister ? 1 : -1 } as CSSProperties}>
                <div className="auth-panels__track" style={height ? { height } : undefined}>
                  {ORDER.map((key) => {
                    if (key !== shown && key !== leaving) return null;
                    const { Form } = MODES[key];
                    const active = key === shown;
                    return active ? (
                      <div key={key} ref={panelRef} role="tabpanel" id="auth-panel" aria-labelledby={canRegister ? `auth-tab-${key}` : undefined}>
                        <Form />
                      </div>
                    ) : (
                      <div key={key} aria-hidden="true" inert className="auth-exit">
                        <Form />
                      </div>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          <p className="auth-main__legal">
            <Link to="/privacy">Privacy Policy</Link>
            <span aria-hidden="true">·</span>
            <Link to="/terms">Terms of Use</Link>
            <span aria-hidden="true">·</span>
            <Link to="/contact">Contact</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
