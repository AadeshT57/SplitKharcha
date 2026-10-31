import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { badRequest } from '../../common/errors.js';
import { amountPaiseSchema, idParam, isoDateSchema } from '../../common/validation.js';
import { type CurrencyCode, convertMinor, currencySchema, exchangeRateSchema } from '../../lib/currency.js';
import { MAX_AMOUNT_PAISE } from '../../lib/money.js';
import { type ComputedSplit, type SplitInput, computeSplits, itemizedTotal, splitInputSchema } from '../finance/splits.js';

export const EXPENSE_CATEGORIES = [
  'FOOD',
  'GROCERIES',
  'TRAVEL',
  'ACCOMMODATION',
  'RENT',
  'UTILITIES',
  'ENTERTAINMENT',
  'SUBSCRIPTIONS',
  'SHOPPING',
  'HEALTH',
  'OTHER',
] as const;

export const foreignAmountSchema = z.object({
  currency: currencySchema,
  amountMinor: z.number().int().positive('Amount must be greater than zero').max(MAX_AMOUNT_PAISE),
  rate: exchangeRateSchema,
});

export const expenseBodySchema = z.object({
  description: z.string().trim().min(1, 'Description is required').max(140),
  // Optional when the amount is derived: from a foreign amount, or from itemised lines.
  amountPaise: amountPaiseSchema.optional(),
  paidById: idParam,
  expenseDate: isoDateSchema,
  category: z.enum(EXPENSE_CATEGORIES).default('OTHER'),
  notes: z.string().trim().max(1000).optional(),
  split: splitInputSchema,
  foreign: foreignAmountSchema.optional(),
});

export type ExpenseBody = z.infer<typeof expenseBodySchema>;

/** Split types that do not depend on exact amounts, so they can follow a converted total. */
const PROPORTIONAL_SPLITS: ReadonlySet<SplitInput['type']> = new Set(['EQUAL', 'PERCENTAGE', 'SHARES']);

export type ResolvedExpense = {
  amountPaise: number;
  splits: ComputedSplit[];
  originalCurrency: string | null;
  originalAmountMinor: number | null;
  exchangeRate: Prisma.Decimal | null;
  items: Prisma.InputJsonValue | typeof Prisma.DbNull;
  taxTipPaise: number | null;
};

/** Works out the group-currency total and per-person shares for an expense request. */
export function resolveExpense(body: Pick<ExpenseBody, 'amountPaise' | 'split' | 'foreign'>, groupCurrency: string): ResolvedExpense {
  let amountPaise: number;
  let foreign: Pick<ResolvedExpense, 'originalCurrency' | 'originalAmountMinor' | 'exchangeRate'> = {
    originalCurrency: null,
    originalAmountMinor: null,
    exchangeRate: null,
  };

  if (body.foreign) {
    if (body.foreign.currency === groupCurrency) {
      throw badRequest('SAME_CURRENCY', `This group already uses ${groupCurrency}. Enter the amount directly.`);
    }
    if (!PROPORTIONAL_SPLITS.has(body.split.type)) {
      throw badRequest('FOREIGN_SPLIT_UNSUPPORTED', 'Foreign-currency expenses can be split equally, by percentage or by shares');
    }
    amountPaise = convertMinor(body.foreign.amountMinor, body.foreign.currency, groupCurrency as CurrencyCode, body.foreign.rate);
    foreign = {
      originalCurrency: body.foreign.currency,
      originalAmountMinor: body.foreign.amountMinor,
      exchangeRate: new Prisma.Decimal(body.foreign.rate),
    };
  } else if (body.amountPaise !== undefined) {
    amountPaise = body.amountPaise;
  } else if (body.split.type === 'ITEMIZED') {
    amountPaise = itemizedTotal(body.split);
  } else {
    throw badRequest('AMOUNT_REQUIRED', 'Enter the expense amount');
  }

  const splits = computeSplits(amountPaise, body.split);
  return {
    amountPaise,
    splits,
    ...foreign,
    items: body.split.type === 'ITEMIZED' ? body.split.items : Prisma.DbNull,
    taxTipPaise: body.split.type === 'ITEMIZED' ? body.split.taxTipPaise : null,
  };
}
