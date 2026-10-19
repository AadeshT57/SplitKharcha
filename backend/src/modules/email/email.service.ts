import nodemailer, { type Transporter } from 'nodemailer';
import { env, isProduction, isTest } from '../../config/env.js';
import { formatMoney } from '../../lib/currency.js';
import { logger } from '../../lib/logger.js';

export type OutgoingEmail = { to: string; subject: string; text: string; html: string };

type PaymentMethodName = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CARD' | 'OTHER';
const PAYMENT_METHOD_LABELS: Record<PaymentMethodName, string> = {
  CASH: 'cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'bank transfer',
  CARD: 'card',
  OTHER: 'another method',
};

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
<p style="font-size:12px;color:#6b7280">SplitKharcha records shared expenses. It never moves money between bank accounts.</p>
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
      'Verify your SplitKharcha email',
      layout(`Welcome, ${name}`, ['Confirm your email address to start using SplitKharcha. This link expires in 24 hours.'], {
        label: 'Verify email',
        url: link('/verify-email', token),
      }),
    );
  },

  sendPasswordReset(to: string, token: string) {
    return send(
      to,
      'Reset your SplitKharcha password',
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
      'Your SplitKharcha password was changed',
      layout('Password changed', [
        'The password for your SplitKharcha account was just changed and all other sessions were signed out.',
        'If this was not you, reset your password immediately using "Forgot password" on the login page.',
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
          'Once you have paid them, record the repayment in SplitKharcha so everyone’s balances stay correct.',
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
      'Your SplitKharcha weekly summary',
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
      `[SplitKharcha ${p.severity}] Security alert`,
      layout('New security alert', [p.summary, 'Review it in the admin portal and acknowledge it once handled.'], {
        label: 'Open alerts',
        url: `${env.APP_URL}/admin/alerts`,
      }),
    );
  },

  sendAccountDeleted(to: string) {
    return send(
      to,
      'Your SplitKharcha account was deleted',
      layout('Account deleted', [
        'Your SplitKharcha account has been deleted and you have been signed out everywhere.',
        'Past shared expenses remain in your former groups under the name "Deleted user" so their balances stay correct.',
        'If you did not do this, contact support immediately.',
      ]),
    );
  },

  sendMfaChanged(to: string, change: 'enabled' | 'disabled' | 'codes-regenerated') {
    const copy = {
      enabled: ['Two-step verification turned on', 'From now on, logging in also needs a code from your authenticator app or one of your recovery codes.'],
      disabled: ['Two-step verification turned off', 'Logging in now needs only your password or Google account.'],
      'codes-regenerated': ['New recovery codes created', 'Your previous recovery codes no longer work. Keep the new ones somewhere safe.'],
    } as const;
    const [heading, body] = copy[change];
    return send(
      to,
      `SplitKharcha: ${heading.toLowerCase()}`,
      layout(heading, [body, 'If this was not you, reset your password immediately and review your active sessions.']),
    );
  },

  sendRecoveryCodeUsed(to: string, remaining: number) {
    return send(
      to,
      'A SplitKharcha recovery code was used',
      layout('Recovery code used to log in', [
        `One of your recovery codes was just used to log in. You have ${remaining} unused ${remaining === 1 ? 'code' : 'codes'} left.`,
        remaining <= 3 ? 'Create a new set under Security → Two-step verification soon.' : 'Each code works only once.',
        'If this was not you, reset your password immediately and review your active sessions.',
      ]),
    );
  },

  sendRepaymentToConfirm(
    to: string,
    p: {
      recipientName: string;
      payerName: string;
      groupName: string;
      groupId: string;
      amountMinor: number;
      currency: string;
      method: PaymentMethodName;
      settledOn: string;
      reference: string | null;
      reminder?: boolean;
    },
  ) {
    const amount = formatMoney(p.amountMinor, p.currency);
    const how = p.method === 'OTHER' ? '' : ` by ${PAYMENT_METHOD_LABELS[p.method]}`;
    return send(
      to,
      p.reminder ? `Reminder: did ${p.payerName} pay you ${amount}?` : `Did ${p.payerName} pay you ${amount}?`,
      layout(
        `Hi ${p.recipientName}`,
        [
          `${p.payerName} recorded paying you ${amount}${how} on ${p.settledOn} in "${p.groupName}".`,
          ...(p.reference ? [`Transaction reference: ${p.reference}`] : []),
          ...(p.reminder ? [`${p.payerName} is still waiting for you to confirm whether it arrived.`] : []),
          'Check that the money reached you, then confirm or reject it in SplitKharcha. Balances only change once you confirm.',
        ],
        { label: 'Review repayment', url: `${env.APP_URL}/app/groups/${encodeURIComponent(p.groupId)}?tab=settlements` },
      ),
    );
  },

  sendRepaymentRejected(
    to: string,
    p: { payerName: string; recipientName: string; groupName: string; groupId: string; amountMinor: number; currency: string; reason: string | null },
  ) {
    const amount = formatMoney(p.amountMinor, p.currency);
    return send(
      to,
      `Repayment of ${amount} was not confirmed`,
      layout(
        `Hi ${p.payerName}`,
        [
          `${p.recipientName} said they did not receive the ${amount} repayment recorded in "${p.groupName}". Balances were not changed.`,
          ...(p.reason ? [`Their note: ${p.reason}`] : []),
          'Check the transfer with them, then record it again once it has gone through.',
        ],
        { label: 'Open group', url: `${env.APP_URL}/app/groups/${encodeURIComponent(p.groupId)}?tab=settlements` },
      ),
    );
  },

  sendGoogleLinked(to: string) {
    return send(
      to,
      'Google sign-in added to your SplitKharcha account',
      layout('Google sign-in enabled', [
        'You can now log in to SplitKharcha with Google using this email address.',
        'If this was not you, reset your password and review your active sessions.',
      ]),
    );
  },
};

const OPT_OUT_LINE = 'You can turn these emails off any time under Profile → Email preferences.';
