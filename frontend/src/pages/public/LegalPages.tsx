import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { CONTACT_EMAIL, OPERATOR } from '../../lib/contact';

const LAST_UPDATED = '31 October 2026';

function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="legal">
      <header className="legal__head">
        <h1 className="legal__title">{title}</h1>
        <p className="muted">Last updated {LAST_UPDATED}</p>
      </header>
      {children}
    </article>
  );
}

const Contact = () => (
  <>
    <strong className="legal__email">{CONTACT_EMAIL}</strong> (see <Link to="/contact">Contact</Link>)
  </>
);

export function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        SplitKharcha (“we”, “us”) helps groups record shared expenses and repayments. It is operated by {OPERATOR} in India. This policy explains what we
        collect, why, who can see it, and the choices you have. SplitKharcha never holds, moves or has access to your money or bank accounts.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account details:</strong> your name, email address and a password. Passwords are stored only as a one-way hash (Argon2id); we cannot read
          them.
        </li>
        <li>
          <strong>Google sign-in (optional):</strong> if you continue with Google, we receive your name, email address and Google account ID. We do not
          receive your Google password, contacts or any other Google data.
        </li>
        <li>
          <strong>What you add to groups:</strong> group names, members, expenses, how they are split, repayments (including the payment method and any
          reference you enter, such as a UPI transaction ID), comments and receipt images.
        </li>
        <li>
          <strong>Optional profile details:</strong> your UPI ID, if you add one so friends can pay you, and your email preferences.
        </li>
        <li>
          <strong>Security information:</strong> for each sign-in session, the IP address, browser type and time; a log of security events such as logins,
          password changes and two-step verification changes. If you turn on two-step verification, its secret is stored encrypted and recovery codes are
          stored only as hashes.
        </li>
      </ul>
      <p>We do not use advertising, analytics or tracking tools, and we never sell or rent your data.</p>

      <h2>Why we use it</h2>
      <ul>
        <li>To run the service: calculate balances, show your groups, and let members record and confirm repayments.</li>
        <li>To send emails you need: email verification, password reset, security notices, repayment confirmations and, if you keep them on, payment reminders and a weekly summary. You can turn reminders and the summary off in your profile.</li>
        <li>To keep accounts safe: detecting suspicious sign-ins, limiting repeated attempts and investigating abuse.</li>
      </ul>

      <h2>Who can see your information</h2>
      <ul>
        <li>
          <strong>Members of your groups</strong> see your name and email, and the expenses, repayments, comments and receipts in groups you share. People
          who owe you money see your UPI ID if you added one.
        </li>
        <li>
          <strong>Our administrators</strong> can see account details (name, email, status, sign-in and security events) to keep the service secure. They
          cannot see your groups, expenses, balances, repayments or receipts, and they can never see passwords or sign-in tokens.
        </li>
        <li>
          <strong>Service providers</strong> that run the service for us, under their own security and privacy commitments: Vercel (application hosting),
          Neon (database hosting), Brevo (sending email) and, only if you choose it, Google (sign-in). Hosting and the database are located in Singapore,
          so your data is stored outside India.
        </li>
        <li>We will disclose information if Indian law requires it, for example in response to a valid legal order.</li>
      </ul>

      <h2>Cookies and storage on your device</h2>
      <p>
        We use only cookies that are needed for the service to work: a session cookie that keeps you signed in, a security cookie that protects forms
        against cross-site attacks, and a short-lived cookie during Google sign-in. Your browser also stores your theme and sidebar preferences. If you
        install the app, it keeps a copy of pages you recently viewed so they open offline; this copy is cleared when you log out.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>Your data is kept while your account is open.</li>
        <li>Sessions end after 4 hours of inactivity or 7 days at most. Password-reset and verification links expire after a short time and work once.</li>
        <li>
          When you delete your account, we remove your name, email, password, Google link, UPI ID and two-step verification data, sign you out everywhere,
          and delete groups that only you belonged to. Expenses and repayments in groups shared with others stay, shown as “Deleted user”, so the other
          members’ balances remain correct.
        </li>
        <li>Security logs are kept to protect accounts and investigate abuse.</li>
      </ul>

      <h2>Your choices and rights</h2>
      <ul>
        <li>
          <strong>Access and portability:</strong> download everything we store about you from <em>Profile → Your data</em>.
        </li>
        <li>
          <strong>Correction:</strong> update your name, UPI ID and preferences in your profile, or contact us.
        </li>
        <li>
          <strong>Deletion:</strong> delete your account from <em>Profile → Your data</em> once your balances are settled.
        </li>
        <li>
          <strong>Questions or complaints:</strong> under India’s Digital Personal Data Protection Act, 2023 you may ask about or object to how your data is
          handled. Write to us and we will respond within 30 days. If you are not satisfied, you may complain to the Data Protection Board of India.
        </li>
      </ul>

      <h2>Security</h2>
      <p>
        Connections use HTTPS, passwords are hashed, sessions can be ended from <em>Sessions &amp; security</em>, and two-step verification is available
        for every account. No system is perfectly secure; if we learn of a breach that affects you, we will tell you and the authorities as the law
        requires.
      </p>

      <h2>Children</h2>
      <p>SplitKharcha is meant for people aged 18 and over. We do not knowingly collect data from children; if you believe a child has an account, contact us and we will delete it.</p>

      <h2>Changes to this policy</h2>
      <p>If we make important changes, we will update the date above and let you know by email or in the app before they take effect.</p>

      <h2>Contact</h2>
      <p>
        Grievance contact: {OPERATOR}, <Contact />.
      </p>
      <p>
        See also our <Link to="/terms">Terms of Use</Link>.
      </p>
    </LegalPage>
  );
}

export function TermsPage() {
  return (
    <LegalPage title="Terms of Use">
      <p>
        These terms apply when you use SplitKharcha, operated by {OPERATOR} in India. By creating an account or using the service, you agree to them. If you
        don’t agree, please don’t use SplitKharcha.
      </p>

      <h2>What SplitKharcha is</h2>
      <p>
        SplitKharcha is a record-keeping tool for shared expenses. It is not a bank, wallet or payment service. It never holds or transfers money; UPI links
        only open your own payment app, and a repayment is marked as received only when the person who received it confirms it. Balances are based on what
        group members enter, and we don’t verify that payments actually happened.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You must be at least 18 years old and give accurate information.</li>
        <li>Keep your password and recovery codes private. You are responsible for activity on your account.</li>
        <li>Tell us straight away at <Contact /> if you think someone else has accessed your account.</li>
      </ul>

      <h2>Acceptable use</h2>
      <p>You agree not to:</p>
      <ul>
        <li>enter false expenses or repayments to mislead other members;</li>
        <li>upload anything illegal, abusive, or that you don’t have the right to share;</li>
        <li>add people to groups or send invitations to harass or spam them;</li>
        <li>try to access other people’s accounts or data, probe or disrupt the service, or get around its security or limits.</li>
      </ul>
      <p>We may suspend or close accounts that break these rules or put other users at risk.</p>

      <h2>Your content</h2>
      <p>
        You keep ownership of what you add. You allow us to store and show it to the members of your groups so the service can work. Group members can see
        the expenses, comments and receipts in groups you share.
      </p>

      <h2>Disagreements between members</h2>
      <p>
        Money owed between members is a matter between them. SplitKharcha is not a party to those arrangements and cannot settle disputes about who owes
        what. Our administrators cannot see group finances, so please resolve disagreements within your group.
      </p>

      <h2>Availability and changes</h2>
      <p>
        We work to keep SplitKharcha available and accurate, but it is provided “as is”, without guarantees that it will always be available or free of
        errors. We may change or stop features; for important changes we will give notice where we reasonably can. Download your data regularly if it
        matters to you.
      </p>

      <h2>Liability</h2>
      <p>
        To the extent the law allows, we are not liable for indirect losses, or for losses caused by information entered by users, payments made outside the
        service, or events beyond our reasonable control. Nothing in these terms limits rights you have under Indian consumer law.
      </p>

      <h2>Ending your use</h2>
      <p>You can delete your account at any time from your profile once your balances are settled. What happens to your data is explained in our <Link to="/privacy">Privacy Policy</Link>.</p>

      <h2>Governing law</h2>
      <p>These terms are governed by the laws of India, and courts in India have jurisdiction over disputes.</p>

      <h2>Contact</h2>
      <p>
        Questions about these terms: <Contact />.
      </p>
    </LegalPage>
  );
}
