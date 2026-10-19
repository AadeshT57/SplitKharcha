import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { formatRate, resetFxCache } from '../../src/modules/fx/fx.service.js';
import { Client, createCustomer, resetDatabase } from '../helpers.js';

const realFetch = globalThis.fetch;
const providerPayload = {
  result: 'success',
  base_code: 'USD',
  time_last_update_unix: 1_791_331_200,
  rates: { USD: 1, INR: 88.5, EUR: 0.86, JPY: 150.25, KWD: 0.307 },
};

function stubProvider(response: () => Promise<Response>) {
  const spy = vi.fn(response);
  vi.stubGlobal('fetch', spy);
  return spy;
}

beforeEach(async () => {
  await resetDatabase();
  resetFxCache();
});
afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.fetch = realFetch;
});
afterAll(() => prisma.$disconnect());

describe('live exchange rates', () => {
  it('returns a cross rate from the cached daily snapshot', async () => {
    const spy = stubProvider(async () => Response.json(providerPayload));
    const { client } = await createCustomer('Rate Reader');

    const res = await client.get('/api/v1/fx/rate?from=EUR&to=INR').expect(200);
    expect(res.body).toMatchObject({ from: 'EUR', to: 'INR', rate: formatRate(88.5 / 0.86), source: 'ExchangeRate-API' });
    expect(res.body.asOf).toBe(new Date(providerPayload.time_last_update_unix * 1000).toISOString());

    await client.get('/api/v1/fx/rate?from=JPY&to=KWD').expect(200);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('reports 503 when the provider is down, so the user can type the rate', async () => {
    stubProvider(async () => new Response('nope', { status: 500 }));
    const { client } = await createCustomer('Rate Reader');
    const res = await client.get('/api/v1/fx/rate?from=EUR&to=INR').expect(503);
    expect(res.body.error.code).toBe('FX_UNAVAILABLE');
  });

  it('validates currencies and requires a signed-in customer', async () => {
    stubProvider(async () => Response.json(providerPayload));
    const { client } = await createCustomer('Rate Reader');
    await client.get('/api/v1/fx/rate?from=EUR&to=EUR').expect(400);
    await client.get('/api/v1/fx/rate?from=XXX&to=INR').expect(400);

    const anonymous = await new Client().init();
    await anonymous.get('/api/v1/fx/rate?from=EUR&to=INR').expect(401);
  });
});

describe('formatRate', () => {
  it('fits the 8-decimal rate format and rejects unusable values', () => {
    expect(formatRate(102.906976744186)).toBe('102.90697674');
    expect(formatRate(83)).toBe('83');
    expect(formatRate(0.0000021)).toBe('0.0000021');
    expect(formatRate(0.000000001)).toBeNull();
    expect(formatRate(0)).toBeNull();
    expect(formatRate(Number.NaN)).toBeNull();
  });
});
