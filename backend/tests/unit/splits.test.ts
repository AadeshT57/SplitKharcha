import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/common/errors.js';
import { computeSplits } from '../../src/modules/finance/splits.js';

const sum = (xs: Array<{ sharePaise: number }>) => xs.reduce((a, s) => a + s.sharePaise, 0);

function errorCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    return err instanceof AppError ? err.code : 'UNKNOWN';
  }
  return undefined;
}

describe('computeSplits — EQUAL', () => {
  it('splits ₹2,000 equally among four people', () => {
    const result = computeSplits(200000, { type: 'EQUAL', participantIds: ['a', 'b', 'c', 'd'] });
    expect(result.map((r) => r.sharePaise)).toEqual([50000, 50000, 50000, 50000]);
  });

  it('distributes leftover paise to the first participants so the total is exact', () => {
    const result = computeSplits(100, { type: 'EQUAL', participantIds: ['a', 'b', 'c'] });
    expect(result.map((r) => r.sharePaise)).toEqual([34, 33, 33]);
    expect(sum(result)).toBe(100);
  });

  it('handles a single paisa among many participants', () => {
    const result = computeSplits(1, { type: 'EQUAL', participantIds: ['a', 'b', 'c'] });
    expect(result.map((r) => r.sharePaise)).toEqual([1, 0, 0]);
  });

  it('rejects duplicate participants', () => {
    expect(errorCode(() => computeSplits(100, { type: 'EQUAL', participantIds: ['a', 'a'] }))).toBe('DUPLICATE_PARTICIPANT');
  });

  it('rejects non-positive or fractional amounts', () => {
    expect(errorCode(() => computeSplits(0, { type: 'EQUAL', participantIds: ['a'] }))).toBe('INVALID_AMOUNT');
    expect(errorCode(() => computeSplits(10.5, { type: 'EQUAL', participantIds: ['a'] }))).toBe('INVALID_AMOUNT');
  });
});

describe('computeSplits — EXACT', () => {
  it('accepts shares that add up to the total', () => {
    const result = computeSplits(120000, {
      type: 'EXACT',
      shares: [
        { userId: 'a', amountPaise: 70000 },
        { userId: 'b', amountPaise: 50000 },
      ],
    });
    expect(sum(result)).toBe(120000);
  });

  it('rejects shares that do not add up, reporting both totals', () => {
    try {
      computeSplits(100000, {
        type: 'EXACT',
        shares: [
          { userId: 'a', amountPaise: 40000 },
          { userId: 'b', amountPaise: 40000 },
        ],
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(AppError);
      expect((err as AppError).code).toBe('SPLIT_TOTAL_MISMATCH');
      expect((err as AppError).details).toEqual({ expectedPaise: 100000, actualPaise: 80000 });
    }
  });
});

describe('computeSplits — PERCENTAGE', () => {
  it('splits 33.33/33.33/33.34 of ₹1 without losing a paisa', () => {
    const result = computeSplits(100, {
      type: 'PERCENTAGE',
      shares: [
        { userId: 'a', basisPoints: 3333 },
        { userId: 'b', basisPoints: 3333 },
        { userId: 'c', basisPoints: 3334 },
      ],
    });
    expect(sum(result)).toBe(100);
    expect(result.map((r) => r.basisPoints)).toEqual([3333, 3333, 3334]);
  });

  it('uses the largest remainder to assign leftover paise', () => {
    // 1001 paise: a=50% → 500.5, b=50% → 500.5. One extra paisa goes to the first on a tie.
    const result = computeSplits(1001, {
      type: 'PERCENTAGE',
      shares: [
        { userId: 'a', basisPoints: 5000 },
        { userId: 'b', basisPoints: 5000 },
      ],
    });
    expect(result.map((r) => r.sharePaise)).toEqual([501, 500]);
  });

  it('rejects percentages that do not total 100%', () => {
    expect(
      errorCode(() =>
        computeSplits(100, {
          type: 'PERCENTAGE',
          shares: [
            { userId: 'a', basisPoints: 5000 },
            { userId: 'b', basisPoints: 4999 },
          ],
        }),
      ),
    ).toBe('SPLIT_PERCENT_MISMATCH');
  });
});

describe('computeSplits — invariant', () => {
  it('always sums exactly to the total across 2,000 random cases', () => {
    let seed = 42;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    for (let i = 0; i < 2000; i += 1) {
      const total = 1 + Math.floor(rand() * 10_000_000);
      const n = 1 + Math.floor(rand() * 12);
      const ids = Array.from({ length: n }, (_, k) => `u${k}`);

      expect(sum(computeSplits(total, { type: 'EQUAL', participantIds: ids }))).toBe(total);

      const weights = ids.map(() => rand());
      const weightSum = weights.reduce((a, b) => a + b, 0);
      const bps = weights.map((w) => Math.floor((w / weightSum) * 10000));
      bps[0]! += 10000 - bps.reduce((a, b) => a + b, 0);
      const pct = computeSplits(total, { type: 'PERCENTAGE', shares: ids.map((userId, k) => ({ userId, basisPoints: bps[k]! })) });
      expect(sum(pct)).toBe(total);
      expect(pct.every((s) => s.sharePaise >= 0)).toBe(true);
    }
  });
});
