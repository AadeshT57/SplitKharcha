import { Check, Clock, Copy, Flag, LifeBuoy, MapPin, ShieldCheck, UserRound, type LucideIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CONTACT_EMAIL, OPERATOR } from '../../lib/contact';

const COPIED_MS = 2000;

const TOPICS: Array<{ icon: LucideIcon; title: string; text: string }> = [
  {
    icon: LifeBuoy,
    title: 'Account & technical support',
    text: 'Trouble signing in, a bug, or a question about how something works. Include the email on your account and what you were trying to do. Never send your password, verification codes or recovery codes.',
  },
  {
    icon: ShieldCheck,
    title: 'Privacy & data requests',
    text: 'Access, correction or deletion of your data, or a question about how we handle it. You can also export or delete your data yourself under Profile → Your data.',
  },
  {
    icon: Flag,
    title: 'A problem in a group',
    text: 'An expense or repayment looks wrong. Include the group name and what you expected to see. Write to us for anything urgent.',
  },
];

const DETAILS: Array<{ icon: LucideIcon; label: string; value: string }> = [
  { icon: UserRound, label: 'Operated by', value: OPERATOR },
  { icon: MapPin, label: 'Location', value: 'India' },
  { icon: Clock, label: 'Response time', value: 'Usually within 2 business days' },
];

/** The address copies on click instead of opening a mail app. */
function CopyEmail() {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const t = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(t);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
      setFailed(false);
      setCopied(true);
    } catch {
      setFailed(true);
    }
  }

  return (
    <>
      <button type="button" className="contact-email" onClick={() => void copy()}>
        <span className="contact-email__address">
          {CONTACT_EMAIL.split('@')[0]}@<wbr />
          {CONTACT_EMAIL.split('@')[1]}
        </span>
        {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} className="contact-email__icon" aria-hidden="true" />}
        <span className="sr-only">{copied ? 'Copied' : 'Copy email address'}</span>
      </button>
      <span role="status" className="sr-only">
        {copied ? 'Email address copied' : ''}
      </span>
      {failed && <p className="caption">Couldn’t copy automatically. Select the address and copy it.</p>}
    </>
  );
}

export function ContactPage() {
  return (
    <div className="contact">
      <header className="contact__head">
        <p className="contact__kicker">Contact</p>
        <h1 className="contact__title">We're here to help</h1>
        <p className="contact__lead">Reach the SplitKharcha team by email. Click the address to copy it.</p>
      </header>

      <div className="contact__layout">
        <section className="contact__panel" aria-labelledby="contact-email">
          <h2 id="contact-email" className="contact__email-label">
            Email us
          </h2>
          <CopyEmail />
          <dl className="contact__facts">
            {DETAILS.map(({ icon: Icon, label, value }) => (
              <div key={label} className="contact__fact">
                <span className="contact__icon">
                  <Icon size={16} aria-hidden="true" />
                </span>
                <div>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="contact-topics">
          <h2 id="contact-topics" className="sr-only">
            What we can help with
          </h2>
          <ul className="contact__topics">
            {TOPICS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="contact__topic">
                <span className="contact__icon contact__icon--lg">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <div>
                  <h3>{title}</h3>
                  <p>{text}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="contact__note">
            SplitKharcha does not hold or transfer money. Settle repayments directly with the other person. See our <Link to="/privacy">Privacy Policy</Link> and{' '}
            <Link to="/terms">Terms of Use</Link>.
          </p>
        </section>
      </div>
    </div>
  );
}
