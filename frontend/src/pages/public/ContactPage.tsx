import { Check, Copy, KeyRound, Mail, MapPin, ShieldAlert, UserRound } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CONTACT_EMAIL, OPERATOR } from '../../lib/contact';

const COPIED_MS = 2000;

/** The address is shown as text with a copy button instead of a mailto: link, so nothing opens a mail app. */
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
    <div className="contact-email">
      <span className="contact-email__address">
        {CONTACT_EMAIL.split('@')[0]}@<wbr />
        {CONTACT_EMAIL.split('@')[1]}
      </span>
      <button type="button" className="btn btn--secondary" onClick={copy}>
        {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
        {copied ? 'Copied' : 'Copy email address'}
      </button>
      <span role="status" className="sr-only">
        {copied ? 'Email address copied' : ''}
      </span>
      {failed && <p className="caption">Couldn’t copy automatically. Select the address above and copy it.</p>}
    </div>
  );
}

export function ContactPage() {
  return (
    <div className="contact">
      <header className="contact__head">
        <h1 className="contact__title">Contact us</h1>
        <p className="contact__lead">Questions, feedback or a problem with your account? Write to us and we’ll get back to you.</p>
      </header>

      <section className="contact__card contact__card--primary" aria-labelledby="contact-email">
        <span className="contact__icon">
          <Mail size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 id="contact-email">Email support</h2>
          <p>For help with your account, groups, expenses or repayments.</p>
          <CopyEmail />
        </div>
      </section>

      <div className="contact__grid">
        <section className="contact__card" aria-labelledby="contact-grievance">
          <span className="contact__icon">
            <UserRound size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 id="contact-grievance">Grievance officer</h2>
            <p>
              {OPERATOR}, at the email address above. See the <Link to="/privacy">Privacy Policy</Link> for how we handle your data.
            </p>
          </div>
        </section>
        <section className="contact__card" aria-labelledby="contact-location">
          <span className="contact__icon">
            <MapPin size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 id="contact-location">Location</h2>
            <p>SplitKharcha is built and operated in India.</p>
          </div>
        </section>
      </div>

      <section className="contact__tips" aria-labelledby="contact-tips">
        <h2 id="contact-tips">Before you write</h2>
        <ul>
          <li>
            <Mail size={16} aria-hidden="true" />
            <span>
              Write from the email address on your account so we can find it.
            </span>
          </li>
          <li>
            <ShieldAlert size={16} aria-hidden="true" />
            <span>
              Never send your password, verification codes or recovery codes. We will never ask for them.
            </span>
          </li>
          <li>
            <KeyRound size={16} aria-hidden="true" />
            <span>
              Locked out? You can <Link to="/forgot-password">reset your password</Link> yourself at any time.
            </span>
          </li>
        </ul>
      </section>
    </div>
  );
}
