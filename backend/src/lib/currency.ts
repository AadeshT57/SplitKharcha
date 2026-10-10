import { z } from 'zod';
import { badRequest } from '../common/errors.js';
import { MAX_AMOUNT_PAISE } from './money.js';

/** Supported currencies and their ISO 4217 minor-unit exponents. */
export const CURRENCIES = {
  INR: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  AED: 2,
  SGD: 2,
  AUD: 2,
  CAD: 2,
  CHF: 2,
  NZD: 2,
  THB: 2,
  MYR: 2,
  IDR: 2,
  LKR: 2,
  NPR: 2,
  BDT: 2,
  HKD: 2,
  CNY: 2,
  SAR: 2,
  QAR: 2,
  ZAR: 2,
  JPY: 0,
  KRW: 0,
  VND: 0,
  KWD: 3,
  BHD: 3,
  OMR: 3,
} as const;

export type CurrencyCode = keyof typeof CURRENCIES;
export const CURRENCY_CODES = Object.keys(CURRENCIES) as [CurrencyCode, ...CurrencyCode[]];
export const currencySchema = z.enum(CURRENCY_CODES, { message: 'Choose a supported currency' });

export function exponentOf(code: string): number {
  return (CURRENCIES as Record<string, number>)[code] ?? 2;
}

/** Minor units → plain decimal string in major units, e.g. 123456 INR → "1234.56". */
export function minorToDecimal(amountMinor: number, code: string): string {
  const exp = exponentOf(code);
  const sign = amountMinor < 0 ? '-' : '';
  const abs = Math.abs(amountMinor);
  if (exp === 0) return `${sign}${abs}`;
  const divisor = 10 ** exp;
  return `${sign}${Math.floor(abs / divisor)}.${String(abs % divisor).padStart(exp, '0')}`;
}

/** Human-readable amount for emails, e.g. "₹1,234.56" or "$12.00". */
export function formatMoney(amountMinor: number, code: string): string {
  const exp = exponentOf(code);
  return new Intl.NumberFormat(code === 'INR' ? 'en-IN' : 'en-US', {
    style: 'currency',
    currency: code,
    minimumFractionDigits: exp,
    maximumFractionDigits: exp,
  }).format(amountMinor / 10 ** exp);
}

const RATE_DECIMALS = 8;
/** "83.12" style decimal: up to 8 decimal places, positive, at most 1,000,000. */
export const exchangeRateSchema = z
  .string()
  .trim()
  .regex(/^\d{1,7}(\.\d{1,8})?$/, 'Enter the rate as a number, e.g. 83.25')
  .refine((v) => Number(v) > 0, 'The exchange rate must be greater than zero');

function rateToScaled(rate: string): bigint {
  const [whole, frac = ''] = rate.split('.');
  return BigInt(whole! + frac.padEnd(RATE_DECIMALS, '0'));
}

/**
 * Converts an amount in the original currency's minor unit into the group currency's minor unit
 * with a fixed rate (1 original unit = `rate` group units). Exact integer arithmetic,
 * rounded half away from zero.
 */
export function convertMinor(amountMinor: number, from: CurrencyCode, to: CurrencyCode, rate: string): number {
  const exponentShift = CURRENCIES[to] - CURRENCIES[from];
  let numerator = BigInt(amountMinor) * rateToScaled(rate);
  let denominator = 10n ** BigInt(RATE_DECIMALS);
  if (exponentShift >= 0) numerator *= 10n ** BigInt(exponentShift);
  else denominator *= 10n ** BigInt(-exponentShift);
  const result = Number((numerator * 2n + denominator) / (denominator * 2n));
  if (result <= 0) throw badRequest('AMOUNT_TOO_SMALL', 'The converted amount rounds to zero');
  if (result > MAX_AMOUNT_PAISE) throw badRequest('AMOUNT_TOO_LARGE', 'The converted amount is too large');
  return result;
}
