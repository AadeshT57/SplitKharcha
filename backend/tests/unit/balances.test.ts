import { describe, expect, it } from 'vitest';
import { computeNetBalances, simplifyDebts } from '../../src/modules/finance/balances.js';
import { computeSplits } from '../../src/modules/finance/splits.js';

const everyone = ['asha', 'rohan', 'meera', 'kabir'];
const expense = (paidById: string, amountPaise: number, participants = everyone) => ({
  paidById,
  amountPaise,
  splits: computeSplits(amountPaise, { type: 'EQUAL', participantIds: participants }),
});

describe('computeNetBalances', () => {
  it('matches the Goa trip example: ₹2,000 dinner, ₹1,200 taxi, ₹800 groceries', () => {
    const balances = computeNetBalances(
      everyone,
      [expense('asha', 200000), expense('rohan', 120000), expense('meera', 80000)],
      [],
    );
    // Each person's share is ₹1,000.
    expect(Object.fromEntries(balances)).toEqual({ asha: 100000, rohan: 20000, meera: -20000, kabir: -100000 });
  });

  it('applies repayments: payer balance rises, recipient balance falls', () => {
    const balances = computeNetBalances(['a', 'b'], [expense('a', 10000, ['a', 'b'])], [
      { fromUserId: 'b', toUserId: 'a', amountPaise: 5000 },
    ]);
    expect(Object.fromEntries(balances)).toEqual({ a: 0, b: 0 });
  });

  it('includes people who appear in history even if not in the member list', () => {
    const balances = computeNetBalances(['a'], [expense('a', 1000, ['a', 'former'])], []);
    expect(balances.get('former')).toBe(-500);
  });
});

describe('simplifyDebts', () => {
  it('settles the Goa example in two transfers', () => {
    const balances = new Map([
      ['asha', 100000],
      ['rohan', 20000],
      ['meera', -20000],
      ['kabir', -100000],
    ]);
    expect(simplifyDebts(balances)).toEqual([
      { fromUserId: 'kabir', toUserId: 'asha', amountPaise: 100000 },
      { fromUserId: 'meera', toUserId: 'rohan', amountPaise: 20000 },
    ]);
  });

  it('returns nothing when everyone is settled', () => {
    expect(simplifyDebts(new Map([['a', 0], ['b', 0]]))).toEqual([]);
  });

  it('clears every balance using at most n-1 transfers (random cases)', () => {
    let seed = 7;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < 500; i += 1) {
      const n = 2 + Math.floor(rand() * 10);
      const ids = Array.from({ length: n }, (_, k) => `u${k}`);
      const expenses = Array.from({ length: 1 + Math.floor(rand() * 15) }, () => {
        const participants = ids.filter(() => rand() > 0.3);
        return expense(ids[Math.floor(rand() * n)]!, 1 + Math.floor(rand() * 500000), participants.length ? participants : ids);
      });
      const balances = computeNetBalances(ids, expenses, []);
      expect([...balances.values()].reduce((a, b) => a + b, 0)).toBe(0);

      const transfers = simplifyDebts(balances);
      expect(transfers.length).toBeLessThanOrEqual(n - 1);
      const after = computeNetBalances(ids, expenses, transfers);
      expect([...after.values()].every((v) => v === 0)).toBe(true);
    }
  });
});
