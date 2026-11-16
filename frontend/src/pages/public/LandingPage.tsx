import {
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  FileDown,
  Globe,
  HandCoins,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LockKeyhole,
  type LucideIcon,
  Plane,
  QrCode,
  Receipt,
  ReceiptText,
  Repeat,
  Scale,
  ShieldCheck,
  Sparkles,
  Split,
  UserRound,
  UserX,
  UsersRound,
  WifiOff,
} from 'lucide-react';
import { useEffect } from 'react';
import { Link, useLocation, useNavigate, useOutletContext } from 'react-router-dom';
import { LogoMark } from '../../layouts/shared';
import { CURRENCY_CODES } from '../../lib/format';

const FEATURES: Array<{ icon: LucideIcon; title: string; body: string }> = [
  { icon: Split, title: 'Split any way', body: 'Equally, by exact amounts, percentages, shares or item by item — accurate to the last paisa.' },
  { icon: Scale, title: 'Know who owes whom', body: 'Live balances for every member and the fewest repayments needed to settle up.' },
  { icon: Globe, title: 'Multi-currency', body: `${CURRENCY_CODES.length} currencies. Log a euro dinner in a rupee group and it’s converted for you.` },
  { icon: ReceiptText, title: 'Receipts & comments', body: 'Attach the bill, discuss an expense, and see a full activity history for the group.' },
  { icon: Repeat, title: 'Repeating expenses', body: 'Rent, subscriptions and bills are added automatically on schedule.' },
  { icon: QrCode, title: 'Pay via UPI', body: 'Open your UPI app with the amount and payee already filled in.' },
  { icon: FileDown, title: 'Reports & exports', body: 'Download CSVs or print a clean PDF report for any group.' },
  { icon: WifiOff, title: 'Works offline', body: 'Install it like an app. Your latest balances stay readable without a connection.' },
];

const STEPS: Array<{ icon: LucideIcon; title: string; body: string }> = [
  { icon: UsersRound, title: 'Create a group', body: 'A trip, a flat, a dinner. Invite friends with a link.' },
  { icon: Receipt, title: 'Add expenses', body: 'Who paid, how much, and how to split it. Takes seconds.' },
  { icon: HandCoins, title: 'Settle up', body: 'Follow the suggested repayments and mark them done.' },
];

const AUDIENCES: Array<{ icon: LucideIcon; title: string; points: string[] }> = [
  {
    icon: Plane,
    title: 'Trip organisers',
    points: ['Log costs in any currency; they convert to the group’s currency', 'Attach the bill or ticket to every expense', 'Share a printable PDF report when the trip ends'],
  },
  {
    icon: Building2,
    title: 'Flat & PG managers',
    points: ['Rent and utilities added automatically every month', 'UPI links with the amount and payee filled in', 'Repayments count only once the recipient confirms them'],
  },
  {
    icon: CalendarDays,
    title: 'Event & team organisers',
    points: ['Split by exact amounts, percentages, shares or items', 'Export every expense to CSV for your own records', 'A full activity history of who added or changed what'],
  },
];

const PRIVACY_POINTS: Array<{ icon: LucideIcon; title: string; body: string }> = [
  { icon: LockKeyhole, title: 'Only your group sees it', body: 'Expenses, balances and receipts are visible to group members only — checked on the server for every request.' },
  { icon: UserX, title: 'Not even administrators', body: 'Administrators manage accounts and platform health. They cannot open your groups, expenses or repayments.' },
  { icon: KeyRound, title: 'Protected sign-in', body: 'Argon2id-hashed passwords, sessions you can sign out anywhere, and optional two-step verification.' },
  { icon: Landmark, title: 'No bank access', body: 'SplitKharcha is a ledger. It never asks for bank details and never holds or moves your money.' },
];

const FAQS: Array<{ q: string; a: string }> = [
  { q: 'Is SplitKharcha free?', a: 'Yes. Creating groups, adding expenses, settling up and exporting reports cost nothing.' },
  { q: 'Does SplitKharcha move money or need my bank details?', a: 'No. It records who paid and who owes. You repay each other however you like — cash, UPI or bank transfer — and mark it done.' },
  { q: 'How do UPI repayments work?', a: 'Tap “Pay via UPI” and your UPI app opens with the payee and amount filled in. After paying, record it; the balance updates once the person you paid confirms they received it.' },
  { q: 'Can a group use more than one currency?', a: `Yes. Each group has a main currency, and you can log expenses in any of ${CURRENCY_CODES.length} currencies. They are converted at today’s rate, which you can adjust.` },
  { q: 'Who can see my groups and expenses?', a: 'Only the members of each group. Administrators cannot open your groups, expenses or repayments.' },
  { q: 'Does it work without internet?', a: 'Install it from your browser like an app. Your latest balances stay readable offline; adding expenses needs a connection.' },
  { q: 'Can I export my data or delete my account?', a: 'Yes. Download a copy of your data or delete your account from your profile at any time.' },
];

const SECTION_IDS = ['features', 'professionals', 'how-it-works', 'privacy', 'faq'];

const BALANCES = [
  { name: 'Asha', amount: 1000 },
  { name: 'Rohan', amount: 200 },
  { name: 'Meera', amount: -200 },
  { name: 'Kabir', amount: -1000 },
];

const rupees = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN')}.00`;

export function LandingPage() {
  const { canRegister } = useOutletContext<{ canRegister: boolean }>();
  const location = useLocation();
  const navigate = useNavigate();
  const target = (location.state as { section?: string } | null)?.section;

  // Footer links on other pages send the section in router state, keeping `#id` out of the address bar.
  useEffect(() => {
    if (!target || !SECTION_IDS.includes(target)) return;
    document.getElementById(target)?.scrollIntoView({ block: 'start' });
    navigate('.', { replace: true, state: null });
  }, [target, navigate]);

  return (
    <div className="lp">
      <section className="lp-hero">
        <div className="lp-hero__glow" aria-hidden="true" />
        <div className="lp-hero__inner">
          <div className="lp-hero__copy">
            <p className="lp-pill">
              <Sparkles size={14} aria-hidden="true" />
              Shared expenses, settled
            </p>
            <h1 className="lp-hero__title">
              Split the bill, <span className="lp-highlight">not the friendship.</span>
            </h1>
            <p className="lp-hero__lead">
              Create a group for a trip, a flat or a dinner. Add expenses as they happen and SplitKharcha works out each person’s share — and the
              simplest way to settle up.
            </p>
            <div className="lp-hero__actions">
              {canRegister && (
                <Link to="/register" className="btn btn--primary btn--large">
                  Get started for free
                  <ArrowRight size={18} aria-hidden="true" />
                </Link>
              )}
              <Link to="/login" className="btn btn--secondary btn--large">
                Log in
              </Link>
            </div>
            <ul className="lp-hero__trust">
              {['No bank details needed', 'Accurate to the paisa', 'Settle up with UPI'].map((t) => (
                <li key={t}>
                  <CheckCircle2 size={16} aria-hidden="true" />
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <AppPreview />
        </div>
      </section>

      <section className="lp-stats" aria-label="At a glance">
        <div className="lp-stats__inner">
          {[
            ['5', 'ways to split'],
            [String(CURRENCY_CODES.length), 'currencies'],
            ['1 tap', 'UPI repayments'],
            ['0', 'access to your bank'],
          ].map(([value, label]) => (
            <div key={label} className="lp-stat">
              <p className="lp-stat__value">{value}</p>
              <p className="lp-stat__label">{label}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="features" className="lp-section">
        <div className="lp-section__head">
          <p className="lp-eyebrow">Features</p>
          <h2 className="lp-section__title">Everything a shared wallet needs</h2>
          <p className="lp-section__lead">From weekend trips to long-term flatmates, SplitKharcha keeps the ledger straight so nobody has to.</p>
        </div>
        <div className="lp-features">
          {FEATURES.map(({ icon: Icon, title, body }) => (
            <article key={title} className="lp-feature">
              <span className="lp-icon-tile" aria-hidden="true">
                <Icon size={20} />
              </span>
              <h3 className="lp-feature__title">{title}</h3>
              <p className="lp-feature__body">{body}</p>
            </article>
          ))}
        </div>
      </section>

      <section id="professionals" className="lp-section lp-section--tinted">
        <div className="lp-section__head">
          <p className="lp-eyebrow">For professionals</p>
          <h2 className="lp-section__title">Keeping the books for a group?</h2>
          <p className="lp-section__lead">If you’re the one who books the villa, collects the rent or settles the event bills, SplitKharcha does the tracking for you.</p>
        </div>
        <div className="lp-audiences">
          {AUDIENCES.map(({ icon: Icon, title, points }) => (
            <article key={title} className="lp-audience">
              <div className="lp-audience__head">
                <span className="lp-icon-tile" aria-hidden="true">
                  <Icon size={20} />
                </span>
                <h3 className="lp-feature__title">{title}</h3>
              </div>
              <ul className="lp-audience__points">
                {points.map((p) => (
                  <li key={p}>
                    <Check size={16} aria-hidden="true" />
                    {p}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>

      <section id="how-it-works" className="lp-section">
        <div className="lp-section__head">
          <p className="lp-eyebrow">How it works</p>
          <h2 className="lp-section__title">Three steps to even</h2>
        </div>
        <ol className="lp-steps">
          {STEPS.map(({ icon: Icon, title, body }, i) => (
            <li key={title} className="lp-step">
              <span className="lp-step__number" aria-hidden="true">
                {i + 1}
              </span>
              <span className="lp-icon-tile lp-icon-tile--large" aria-hidden="true">
                <Icon size={24} />
              </span>
              <h3 className="lp-feature__title">{title}</h3>
              <p className="lp-feature__body">{body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="privacy" className="lp-privacy">
        <div className="lp-privacy__inner">
          <div className="lp-privacy__intro">
            <span className="lp-icon-tile lp-icon-tile--gold lp-icon-tile--large" aria-hidden="true">
              <ShieldCheck size={24} />
            </span>
            <h2 className="lp-section__title">Private by design</h2>
            <p>Money between friends is personal. SplitKharcha is built so that only the people in a group ever see it.</p>
            <Link to="/privacy" className="lp-privacy__link">
              Read our Privacy Policy
              <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <div className="lp-privacy__grid">
            {PRIVACY_POINTS.map(({ icon: Icon, title, body }) => (
              <div key={title} className="lp-privacy__item">
                <Icon size={20} aria-hidden="true" />
                <div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="faq" className="lp-section">
        <div className="lp-section__head">
          <p className="lp-eyebrow">FAQ</p>
          <h2 className="lp-section__title">Questions, answered</h2>
        </div>
        <div className="lp-faq">
          {FAQS.map(({ q, a }) => (
            <details key={q} className="lp-faq__item">
              <summary>
                {q}
                <ChevronDown size={18} aria-hidden="true" />
              </summary>
              <p>{a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="lp-section">
        <div className="lp-cta">
          <div>
            <h2 className="lp-cta__title">Start your first group in under a minute.</h2>
            <p>Invite your friends, add the first expense, and let SplitKharcha do the maths.</p>
          </div>
          <Link to={canRegister ? '/register' : '/login'} className="btn btn--large lp-cta__btn">
            {canRegister ? 'Create your free account' : 'Log in'}
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  );
}

/** A miniature of the real group screen. It alternates a trip split and a rent payment. */
function AppPreview() {
  const max = Math.max(...BALANCES.map((b) => Math.abs(b.amount)));
  return (
    <div className="lp-preview" aria-label="Preview of a trip split, then a monthly rent payment" role="img">
      <div className="lp-preview__window">
        <div className="lp-preview__chrome" aria-hidden="true">
          <span />
          <span />
          <span />
          <p>splitkharcha.com/app/groups</p>
        </div>
        <div className="lp-preview__header">
          <LogoMark />
          <strong>SplitKharcha</strong>
          <span className="avatar lp-preview__avatar">AS</span>
        </div>
        <div className="lp-preview__body">
          <div className="lp-preview__rail" aria-hidden="true">
            <span className="is-active">
              <LayoutDashboard size={16} />
            </span>
            <span>
              <UsersRound size={16} />
            </span>
            <span>
              <UserRound size={16} />
            </span>
            <span>
              <ShieldCheck size={16} />
            </span>
          </div>
          <div className="lp-preview__content">
            <div className="lp-preview__stage">
              <div className="lp-preview__scene lp-preview__scene--trip">
                <div className="lp-preview__title">
                  <strong>Goa Trip</strong>
                  <span className="badge badge--primary">Owner</span>
                  <span className="badge badge--neutral">INR</span>
                </div>
                <div className="lp-preview__stats">
                  <div>
                    <p>Total spent</p>
                    <strong>₹4,000.00</strong>
                  </div>
                  <div>
                    <p>You are owed</p>
                    <strong className="money--positive">₹1,000.00</strong>
                  </div>
                </div>
                <ul className="lp-preview__balances">
                  {BALANCES.map((b) => (
                    <li key={b.name}>
                      <span>{b.name}</span>
                      <span className="lp-preview__bar">
                        <span
                          className={b.amount > 0 ? 'lp-preview__fill lp-preview__fill--pos' : 'lp-preview__fill lp-preview__fill--neg'}
                          style={{ width: `${(Math.abs(b.amount) / max) * 100}%` }}
                        />
                      </span>
                      <span className={b.amount > 0 ? 'money--positive' : 'money--negative'}>
                        {b.amount > 0 ? '+' : '−'}
                        {rupees(b.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
                <div className="callout lp-preview__settle">
                  <p className="callout__title">Simplest way to settle</p>
                  <p>Kabir pays Asha ₹1,000.00</p>
                  <p>Meera pays Rohan ₹200.00</p>
                </div>
              </div>

              <div className="lp-preview__scene lp-preview__scene--rent">
                <div className="lp-preview__title">
                  <strong>Apartment 12</strong>
                  <span className="badge badge--neutral">INR</span>
                </div>
                <ul className="lp-rent__list">
                  <li className="lp-rent__row">
                    <span className="lp-icon-tile lp-icon-tile--small">
                      <Repeat size={14} />
                    </span>
                    <span>
                      <strong>Monthly rent</strong>
                      <small>Asha paid · repeats on the 1st</small>
                    </span>
                    <span>₹36,000.00</span>
                  </li>
                  <li className="lp-rent__row lp-rent__row--late">
                    <span className="lp-icon-tile lp-icon-tile--small">
                      <Receipt size={14} />
                    </span>
                    <span>
                      <strong>Your share</strong>
                      <small>Split equally · 2 members</small>
                    </span>
                    <span className="money--negative">₹18,000.00</span>
                  </li>
                </ul>
                <div className="callout lp-preview__settle">
                  <p className="callout__title">Pay Vikram</p>
                  <p className="lp-rent__pay">
                    <QrCode size={12} aria-hidden="true" />
                    Pay via UPI · ₹18,000.00
                  </p>
                  <p>Payment recorded · awaiting confirmation</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="lp-float lp-float--top lp-float--trip" aria-hidden="true">
        <span className="lp-icon-tile lp-icon-tile--small">
          <Receipt size={14} />
        </span>
        <span>
          <strong>Dinner · ₹2,000</strong>
          <small>Added by Asha · split 4 ways</small>
        </span>
      </div>
      <div className="lp-float lp-float--bottom lp-float--trip" aria-hidden="true">
        <CheckCircle2 size={18} className="money--positive" />
        <span>
          <strong>Meera paid Rohan</strong>
          <small>₹200.00 · settled</small>
        </span>
      </div>
      <div className="lp-float lp-float--top lp-float--rent" aria-hidden="true">
        <span className="lp-icon-tile lp-icon-tile--small">
          <Repeat size={14} />
        </span>
        <span>
          <strong>Rent · ₹36,000</strong>
          <small>Repeats every month</small>
        </span>
      </div>
      <div className="lp-float lp-float--bottom lp-float--rent" aria-hidden="true">
        <QrCode size={18} className="money--negative" />
        <span>
          <strong>Pay Vikram</strong>
          <small>₹18,000.00 via UPI</small>
        </span>
      </div>
    </div>
  );
}
