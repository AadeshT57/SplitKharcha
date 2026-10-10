import nodemailer, { type Transporter } from 'nodemailer';
import { env, isProduction, isTest } from '../../config/env.js';
import { formatMoney } from '../../lib/currency.js';
import { logger } from '../../lib/logger.js';

export type OutgoingEmail = { to: string; subject: string; text: string; html: string };

/** Non-production only: captured messages so tests and local development can follow email links. */
export const devOutbox: OutgoingEmail[] = [];

let transporter: Transporter | null = null;
if (env.SMTP_HOST) {
  transporter = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    ...(env.SMTP_USER && env.SMTP_PASS ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS } } : {}),
  });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

function layout(heading: string, paragraphs: string[], action?: { label: string; url: string }) {
  const text = [heading, '', ...paragraphs, ...(action ? ['', `${action.label}: ${action.url}`] : [])].join('\n');
  const html = `<div style="font-family:system-ui,sans-serif;max-width:520px;margin:auto;color:#1f2937">
<h2 style="color:#0f766e">${escapeHtml(heading)}</h2>
${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join('\n')}
${action ? `<p><a href="${escapeHtml(action.url)}" style="display:inline-block;background:#0f766e;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${escapeHtml(action.label)}</a></p><p style="font-size:12px;color:#6b7280">Or paste this link into your browser: ${escapeHtml(action.url)}</p>` : ''}
<p style="font-size:12px;color:#6b7280">SpendCircle records shared expenses. It never moves money between bank accounts.</p>
</div>`;
  return { text, html };
}

/** Returns false instead of throwing so callers can keep generic, non-enumerating responses. */
async function send(to: string, subject: string, body: { text: string; html: string }): Promise<boolean> {
  const message = { to, subject, ...body };
  if (!isProduction) devOutbox.push(message);
  if (devOutbox.length > 100) devOutbox.shift();

  if (!transporter) {
    if (!isTest) {
      // Development only (production refuses to start without SMTP).
      logger.info({ to, subject }, `[dev email]\n${body.text}`);
    }
    return true;
  }
  try {
    await transporter.sendMail({ from: env.EMAIL_FROM, ...message });
    return true;
  } catch (err) {
    logger.error({ err, subject }, 'Email delivery failed');
    return false;
  }
}

const link = (path: string, token: string) => `${env.APP_URL}${path}?token=${encodeURIComponent(token)}`;

export const emailService = {
  sendVerification(to: string, name: string, token: string) {
    return send(
      to,
      'Verify your SpendCircle email',
      layout(`Welcome, ${name}`, ['Confirm your email address to start using SpendCircle. This link expires in 24 hours.'], {
        label: 'Verify email',
        url: link('/verify-email', token),
      }),
    );
  },

  sendPasswordReset(to: string, token: string) {
    return send(
      to,
      'Reset your SpendCircle password',
      layout(
        'Password reset requested',
        [
          'Use the link below to choose a new password. It expires in 20 minutes and can be used once.',
          'If you did not request this, you can ignore this email. Your password has not changed.',
        ],
        { label: 'Reset password', url: link('/reset-password', token) },
      ),
    );
  },

  sendPasswordChanged(to: string) {
    return send(
      to,
      'Your SpendCircle password was changed',
      layout('Password changed', [
        'The password for your SpendCircle account was just changed and all other sessions were signed out.',
        'If this was not you, reset your password immediately using "Forgot password" on the login page.',
      ]),
    );
  },

  sendRegistrationAttempt(to: string) {
    return send(
      to,
      'SpendCircle sign-up attempt',
      layout('Someone tried to register with your email', [
        'An account already exists for this email address. If this was you, log in or reset your password instead.',
        'If it was not you, no action is needed.',
      ]),
    );
  },

  sendPaymentReminder(
    to: string,
    p: { debtorName: string; creditorName: string; groupName: string; groupId: string; amountMinor: number; currency: string },
  ) {
    const amount = formatMoney(p.amountMinor, p.currency);
    return send(
      to,
      `Reminder: ${amount} for ${p.groupName}`,
      layout(
        `Hi ${p.debtorName}`,
        [
          `${p.creditorName} sent you a friendly reminder about ${amount} in "${p.groupName}".`,
          'Once you have paid them, record the repayment in SpendCircle so everyone’s balances stay correct.',
          OPT_OUT_LINE,
        ],
        { label: 'Open group', url: `${env.APP_URL}/app/groups/${encodeURIComponent(p.groupId)}` },
      ),
    );
  },

  sendWeeklySummary(
    to: string,
    p: { name: string; lines: Array<{ groupName: string; netMinor: number; currency: string }>; newExpenses: number },
  ) {
    const owedLines = p.lines.map((l) =>
      l.netMinor > 0
        ? `${l.groupName}: you are owed ${formatMoney(l.netMinor, l.currency)}`
        : `${l.groupName}: you owe ${formatMoney(-l.netMinor, l.currency)}`,
    );
    return send(
      to,
      'Your SpendCircle weekly summary',
      layout(
        `Your week, ${p.name}`,
        [
          p.newExpenses === 1 ? '1 new expense was added in your groups this week.' : `${p.newExpenses} new expenses were added in your groups this week.`,
          ...owedLines,
          OPT_OUT_LINE,
        ],
        { label: 'Open dashboard', url: `${env.APP_URL}/app/dashboard` },
      ),
    );
  },

  sendSecurityAlert(to: string, p: { summary: string; severity: string }) {
    return send(
      to,
      `[SpendCircle ${p.severity}] Security alert`,
      layout('New security alert', [p.summary, 'Review it in the admin portal and acknowledge it once handled.'], {
        label: 'Open alerts',
        url: `${env.APP_URL}/admin/alerts`,
      }),
    );
  },

  sendAccountDeleted(to: string) {
    return send(
      to,
      'Your SpendCircle account was deleted',
      layout('Account deleted', [
        'Your SpendCircle account has been deleted and you have been signed out everywhere.',
        'Past shared expenses remain in your former groups under the name "Deleted user" so their balances stay correct.',
        'If you did not do this, contact support immediately.',
      ]),
    );
  },

  sendGoogleLinked(to: string) {
    return send(
      to,
      'Google sign-in added to your SpendCircle account',
      layout('Google sign-in enabled', [
        'You can now log in to SpendCircle with Google using this email address.',
        'If this was not you, reset your password and review your active sessions.',
      ]),
    );
  },
};

const OPT_OUT_LINE = 'You can turn these emails off any time under Profile → Email preferences.';
