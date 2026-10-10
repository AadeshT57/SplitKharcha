import { z } from 'zod';
import { badRequest } from '../../common/errors.js';
import { idParam } from '../../common/validation.js';
import { MAX_AMOUNT_PAISE } from '../../lib/money.js';

export const BASIS_POINTS_TOTAL = 10_000;
export const MAX_SHARES_PER_PERSON = 1_000;
export const MAX_ITEMS = 100;

const itemSchema = z.object({
  name: z.string().trim().min(1, 'Name each item').max(80),
  amountPaise: z.number().int().positive('Item amounts must be greater than zero').max(MAX_AMOUNT_PAISE),
  participantIds: z.array(idParam).min(1, 'Choose who shared each item').max(100),
});

export const splitInputSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('EQUAL'),
    participantIds: z.array(idParam).min(1, 'Choose at least one participant').max(100),
  }),
  z.object({
    type: z.literal('EXACT'),
    shares: z
      .array(z.object({ userId: idParam, amountPaise: z.number().int().min(0) }))
      .min(1, 'Add at least one share')
      .max(100),
  }),
  z.object({
    type: z.literal('PERCENTAGE'),
    shares: z
      .array(z.object({ userId: idParam, basisPoints: z.number().int().min(0).max(BASIS_POINTS_TOTAL) }))
      .min(1, 'Add at least one share')
      .max(100),
  }),
  z.object({
    type: z.literal('SHARES'),
    shares: z
      .array(z.object({ userId: idParam, shares: z.number().int().min(1, 'Shares must be at least 1').max(MAX_SHARES_PER_PERSON) }))
      .min(1, 'Add at least one person')
      .max(100),
  }),
  z.object({
    type: z.literal('ITEMIZED'),
    items: z.array(itemSchema).min(1, 'Add at least one item').max(MAX_ITEMS),
    taxTipPaise: z.number().int().min(0).max(MAX_AMOUNT_PAISE).default(0),
  }),
]);

export type SplitInput = z.infer<typeof splitInputSchema>;

export type ComputedSplit = { userId: string; sharePaise: number; basisPoints: number | null; shares: number | null };

function assertUnique(ids: string[], code = 'DUPLICATE_PARTICIPANT', message = 'Each participant can appear only once') {
  if (new Set(ids).size !== ids.length) throw badRequest(code, message);
}

/**
 * Splits `total` in proportion to integer `weights` using the largest-remainder method.
 * BigInt keeps products exact; leftover units go to the largest remainders, ties to the earliest index.
 * The result always sums exactly to `total`.
 */
export function allocateProportionally(total: number, weights: number[]): number[] {
  const weightSum = weights.reduce((a, w) => a + w, 0);
  if (weightSum <= 0) throw badRequest('INVALID_SPLIT', 'The split needs at least one positive weight');
  const T = BigInt(total);
  const W = BigInt(weightSum);
  const parts = weights.map((w, index) => {
    const scaled = T * BigInt(w);
    return { index, floor: Number(scaled / W), remainder: scaled % W };
  });
  let leftover = total - parts.reduce((a, p) => a + p.floor, 0);
  const order = [...parts].sort((a, b) => (b.remainder > a.remainder ? 1 : b.remainder < a.remainder ? -1 : a.index - b.index));
  const extra = new Set<number>();
  for (const p of order) {
    if (leftover === 0) break;
    extra.add(p.index);
    leftover -= 1;
  }
  return parts.map((p) => p.floor + (extra.has(p.index) ? 1 : 0));
}

/** Sum of item amounts plus tax/tip: what an itemised bill must add up to. */
export function itemizedTotal(input: Extract<SplitInput, { type: 'ITEMIZED' }>): number {
  return input.items.reduce((a, i) => a + i.amountPaise, 0) + input.taxTipPaise;
}

/**
 * Converts a split request into per-user shares in integer minor units.
 * Invariant: the returned shares always sum exactly to totalPaise.
 */
export function computeSplits(totalPaise: number, input: SplitInput): ComputedSplit[] {
  if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0) {
    throw badRequest('INVALID_AMOUNT', 'Amount must be a positive whole number of paise');
  }

  switch (input.type) {
    case 'EQUAL': {
      const ids = input.participantIds;
      assertUnique(ids);
      const base = Math.floor(totalPaise / ids.length);
      const remainder = totalPaise % ids.length;
      // The first `remainder` participants absorb one extra paisa each.
      return ids.map((userId, i) => ({ userId, sharePaise: base + (i < remainder ? 1 : 0), basisPoints: null, shares: null }));
    }

    case 'EXACT': {
      assertUnique(input.shares.map((s) => s.userId));
      const sum = input.shares.reduce((acc, s) => acc + s.amountPaise, 0);
      if (sum !== totalPaise) {
        throw badRequest('SPLIT_TOTAL_MISMATCH', 'Exact shares must add up to the expense amount', {
          expectedPaise: totalPaise,
          actualPaise: sum,
        });
      }
      return input.shares.map((s) => ({ userId: s.userId, sharePaise: s.amountPaise, basisPoints: null, shares: null }));
    }

    case 'PERCENTAGE': {
      assertUnique(input.shares.map((s) => s.userId));
      const totalBp = input.shares.reduce((acc, s) => acc + s.basisPoints, 0);
      if (totalBp !== BASIS_POINTS_TOTAL) {
        throw badRequest('SPLIT_PERCENT_MISMATCH', 'Percentages must add up to exactly 100%', {
          expectedBasisPoints: BASIS_POINTS_TOTAL,
          actualBasisPoints: totalBp,
        });
      }
      const amounts = allocateProportionally(totalPaise, input.shares.map((s) => s.basisPoints));
      return input.shares.map((s, i) => ({ userId: s.userId, sharePaise: amounts[i]!, basisPoints: s.basisPoints, shares: null }));
    }

    case 'SHARES': {
      assertUnique(input.shares.map((s) => s.userId));
      const amounts = allocateProportionally(totalPaise, input.shares.map((s) => s.shares));
      return input.shares.map((s, i) => ({ userId: s.userId, sharePaise: amounts[i]!, basisPoints: null, shares: s.shares }));
    }

    case 'ITEMIZED': {
      const expected = itemizedTotal(input);
      if (expected !== totalPaise) {
        throw badRequest('SPLIT_TOTAL_MISMATCH', 'Items plus tax and tip must add up to the expense amount', {
          expectedPaise: totalPaise,
          actualPaise: expected,
        });
      }
      // Per-person subtotal: each item is split equally among the people who shared it.
      const subtotal = new Map<string, number>();
      for (const item of input.items) {
        assertUnique(item.participantIds, 'DUPLICATE_PARTICIPANT', `"${item.name}" lists the same person twice`);
        const parts = allocateProportionally(item.amountPaise, item.participantIds.map(() => 1));
        item.participantIds.forEach((id, i) => subtotal.set(id, (subtotal.get(id) ?? 0) + parts[i]!));
      }
      const ids = [...subtotal.keys()];
      const subtotals = ids.map((id) => subtotal.get(id)!);
      // Tax and tip are shared in proportion to what each person ordered.
      const extras = input.taxTipPaise > 0 ? allocateProportionally(input.taxTipPaise, subtotals) : ids.map(() => 0);
      return ids.map((userId, i) => ({ userId, sharePaise: subtotals[i]! + extras[i]!, basisPoints: null, shares: null }));
    }
  }
}

/** Every user referenced by a split request, for membership checks. */
export function participantsOf(input: SplitInput): string[] {
  switch (input.type) {
    case 'EQUAL':
      return input.participantIds;
    case 'ITEMIZED':
      return [...new Set(input.items.flatMap((i) => i.participantIds))];
    default:
      return input.shares.map((s) => s.userId);
  }
}
