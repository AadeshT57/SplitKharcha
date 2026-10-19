import { z } from 'zod';
import { env } from '../../config/env.js';
import { logger } from '../../lib/logger.js';
import type { CurrencyCode } from '../../lib/currency.js';

const CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const FAILURE_BACKOFF_MS = 5 * 60 * 1000;

const providerSchema = z.object({
  result: z.literal('success'),
  base_code: z.string(),
  time_last_update_unix: z.number(),
  rates: z.record(z.string(), z.number().positive()),
});

type Snapshot = { rates: Map<string, number>; asOf: Date; fetchedAt: number };

let cache: Snapshot | null = null;
let lastFailureAt = 0;
let inFlight: Promise<Snapshot | null> | null = null;

async function fetchSnapshot(): Promise<Snapshot | null> {
  try {
    const response = await fetch(env.FX_RATES_URL, { signal: AbortSignal.timeout(8_000) });
    if (!response.ok) {
      logger.warn({ status: response.status }, 'Exchange rate provider returned an error');
      return null;
    }
    const parsed = providerSchema.safeParse(await response.json());
    if (!parsed.success) {
      logger.warn('Exchange rate provider returned an unexpected payload');
      return null;
    }
    const base = parsed.data.base_code;
    const rates = new Map(Object.entries(parsed.data.rates));
    rates.set(base, 1);
    return { rates, asOf: new Date(parsed.data.time_last_update_unix * 1000), fetchedAt: Date.now() };
  } catch (err) {
    logger.warn({ err }, 'Exchange rate provider unreachable');
    return null;
  }
}

async function snapshot(): Promise<Snapshot | null> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache;
  // After a failure, keep serving the last good snapshot (if any) instead of hammering the provider.
  if (Date.now() - lastFailureAt < FAILURE_BACKOFF_MS) return cache;
  inFlight ??= fetchSnapshot().finally(() => {
    inFlight = null;
  });
  const fresh = await inFlight;
  if (fresh) cache = fresh;
  else lastFailureAt = Date.now();
  return cache;
}

/** Formats a rate to the 8-decimal precision expenses accept, without trailing zeros. */
export function formatRate(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0 || value >= 10_000_000) return null;
  const fixed = value.toFixed(8).replace(/\.?0+$/, '');
  return fixed === '0' ? null : fixed;
}

export type LiveRate = { from: CurrencyCode; to: CurrencyCode; rate: string; asOf: string };

/** Units of `to` per one unit of `from`, from the cached daily snapshot; null when unavailable. */
export async function liveRate(from: CurrencyCode, to: CurrencyCode): Promise<LiveRate | null> {
  const snap = await snapshot();
  const fromRate = snap?.rates.get(from);
  const toRate = snap?.rates.get(to);
  if (!snap || !fromRate || !toRate) return null;
  const rate = formatRate(toRate / fromRate);
  return rate ? { from, to, rate, asOf: snap.asOf.toISOString() } : null;
}

/** Test hook: forget cached rates and back-off state. */
export function resetFxCache(): void {
  cache = null;
  lastFailureAt = 0;
  inFlight = null;
}
