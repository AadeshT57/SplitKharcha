/** Supported currencies and their minor-unit exponents (must match the backend list). */
export const CURRENCIES = {
  INR: 2, USD: 2, EUR: 2, GBP: 2, AED: 2, SGD: 2, AUD: 2, CAD: 2, CHF: 2, NZD: 2, THB: 2, MYR: 2, IDR: 2, LKR: 2,
  NPR: 2, BDT: 2, HKD: 2, CNY: 2, SAR: 2, QAR: 2, ZAR: 2, JPY: 0, KRW: 0, VND: 0, KWD: 3, BHD: 3, OMR: 3,
} as const;
export type CurrencyCode = keyof typeof CURRENCIES;
export const CURRENCY_CODES = Object.keys(CURRENCIES) as CurrencyCode[];

export const exponentOf = (currency: string): number => (CURRENCIES as Record<string, number>)[currency] ?? 2;

function currencySymbol(currency: string): string {
  if (currency === 'INR') return '₹';
  try {
    const part = new Intl.NumberFormat('en', { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0)
      .find((p) => p.type === 'currency');
    return part?.value ?? `${currency} `;
  } catch {
    return `${currency} `;
  }
}

/** Formats integer minor units (paise, cents…) without ever converting through floating point. */
export function formatMoney(minor: number, options: { signed?: boolean; currency?: string } = {}): string {
  const currency = options.currency ?? 'INR';
  const exp = exponentOf(currency);
  const negative = minor < 0;
  const abs = Math.abs(minor);
  const divisor = 10 ** exp;
  const whole = Math.floor(abs / divisor).toLocaleString(currency === 'INR' ? 'en-IN' : 'en-US');
  const fraction = exp > 0 ? `.${String(abs % divisor).padStart(exp, '0')}` : '';
  const sign = negative ? '−' : options.signed && minor > 0 ? '+' : '';
  return `${sign}${currencySymbol(currency)}${whole}${fraction}`;
}

/** "125.5" → 12550 (for a 2-decimal currency). Returns null for anything that is not a valid positive amount. */
export function parseAmount(input: string, currency = 'INR'): number | null {
  const exp = exponentOf(currency);
  const value = input.trim().replace(/,/g, '');
  const pattern = exp === 0 ? /^(\d{1,10})$/ : new RegExp(`^(\\d{1,10})(?:\\.(\\d{1,${exp}}))?$`);
  const match = pattern.exec(value);
  if (!match) return null;
  const minor = Number(match[1]) * 10 ** exp + Number((match[2] ?? '').padEnd(exp, '0') || 0);
  return minor > 0 && Number.isSafeInteger(minor) ? minor : null;
}

export function amountToInput(minor: number, currency = 'INR'): string {
  const exp = exponentOf(currency);
  if (exp === 0) return String(minor);
  const divisor = 10 ** exp;
  const fraction = minor % divisor;
  return fraction === 0 ? String(Math.floor(minor / divisor)) : `${Math.floor(minor / divisor)}.${String(fraction).padStart(exp, '0')}`;
}

/** Same fixed-rate conversion as the server (exact integers, half up), for previews only. */
export function convertMinor(amountMinor: number, from: string, to: string, rate: string): number | null {
  const match = /^(\d{1,7})(?:\.(\d{1,8}))?$/.exec(rate.trim());
  if (!match || amountMinor <= 0) return null;
  const scaled = BigInt(match[1]! + (match[2] ?? '').padEnd(8, '0'));
  if (scaled === 0n) return null;
  const shift = exponentOf(to) - exponentOf(from);
  let numerator = BigInt(amountMinor) * scaled;
  let denominator = 10n ** 8n;
  if (shift >= 0) numerator *= 10n ** BigInt(shift);
  else denominator *= 10n ** BigInt(-shift);
  const result = Number((numerator * 2n + denominator) / (denominator * 2n));
  return result > 0 ? result : null;
}

export const parseRupeesToPaise = (input: string): number | null => parseAmount(input, 'INR');
export const paiseToInput = (paise: number): string => amountToInput(paise, 'INR');

/** "33.33" → 3333 basis points. */
export function parsePercentToBasisPoints(input: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(input.trim());
  if (!match) return null;
  const bp = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return bp <= 10000 ? bp : null;
}

export function formatPercent(basisPoints: number): string {
  return `${(basisPoints / 100).toFixed(basisPoints % 100 === 0 ? 0 : 2)}%`;
}

/** Recent moments read as “3 hours ago”; older dates keep the calendar form. */
export function formatRelative(iso: string): string {
  const then = new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).getTime();
  if (Number.isNaN(then)) return formatDate(iso);
  const minutes = Math.round((Date.now() - then) / 60000);
  if (Math.abs(minutes) < 1) return 'just now';
  if (Math.abs(minutes) < 60) return minutes > 0 ? `${minutes} min ago` : `in ${-minutes} min`;
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return hours > 0 ? `${hours} hour${hours === 1 ? '' : 's'} ago` : `in ${-hours} hours`;
  const days = Math.round(hours / 24);
  if (Math.abs(days) < 7) return days > 0 ? `${days} day${days === 1 ? '' : 's'} ago` : `in ${-days} days`;
  return formatDate(iso);
}

export function formatDate(iso: string): string {
  const date = iso.length === 10 ? new Date(`${iso}T00:00:00`) : new Date(iso);
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatMonth(yyyyMm: string): string {
  return new Date(`${yyyyMm}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function titleCase(value: string): string {
  return value
    .toLowerCase()
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function describeUserAgent(ua: string | null): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

/** Only same-app relative paths are allowed as post-login redirects (prevents open redirects). */
export function safeNextPath(next: string | null): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return null;
  return next;
}
