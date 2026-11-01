import { createRequire } from 'node:module';
import type { Workbook as ExcelWorkbook } from 'exceljs';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/common/errors.js';
import { buildAccountWorkbook, spreadsheetText } from '../../src/modules/account/dataExport.js';
import { convertMinor, minorToDecimal } from '../../src/lib/currency.js';
import { nextOccurrence } from '../../src/lib/dates.js';
import { allocateProportionally, computeSplits, itemizedTotal } from '../../src/modules/finance/splits.js';
import { csvCell } from '../../src/modules/groups/export.service.js';

const { Workbook } = createRequire(import.meta.url)('exceljs') as { Workbook: new () => ExcelWorkbook };

const sum = (xs: Array<{ sharePaise: number }>) => xs.reduce((a, s) => a + s.sharePaise, 0);

function errorCode(fn: () => unknown): string | undefined {
  try {
    fn();
  } catch (err) {
    return err instanceof AppError ? err.code : 'UNKNOWN';
  }
  return undefined;
}

describe('computeSplits — SHARES', () => {
  it('splits 2:1:1 exactly', () => {
    const result = computeSplits(100000, {
      type: 'SHARES',
      shares: [
        { userId: 'a', shares: 2 },
        { userId: 'b', shares: 1 },
        { userId: 'c', shares: 1 },
      ],
    });
    expect(result.map((r) => r.sharePaise)).toEqual([50000, 25000, 25000]);
    expect(result.map((r) => r.shares)).toEqual([2, 1, 1]);
  });

  it('never loses a paisa on awkward ratios', () => {
    const result = computeSplits(1000, {
      type: 'SHARES',
      shares: [
        { userId: 'a', shares: 1 },
        { userId: 'b', shares: 1 },
        { userId: 'c', shares: 1 },
      ],
    });
    expect(sum(result)).toBe(1000);
    expect(result.map((r) => r.sharePaise)).toEqual([334, 333, 333]);
  });

  it('rejects duplicate people', () => {
    expect(
      errorCode(() =>
        computeSplits(100, {
          type: 'SHARES',
          shares: [
            { userId: 'a', shares: 1 },
            { userId: 'a', shares: 2 },
          ],
        }),
      ),
    ).toBe('DUPLICATE_PARTICIPANT');
  });
});

describe('computeSplits — ITEMIZED', () => {
  const bill = {
    type: 'ITEMIZED' as const,
    items: [
      { name: 'Pizza', amountPaise: 60000, participantIds: ['a', 'b', 'c'] },
      { name: 'Wine', amountPaise: 30000, participantIds: ['a'] },
    ],
    taxTipPaise: 9000,
  };

  it('splits each item among its sharers and spreads tax and tip by subtotal', () => {
    expect(itemizedTotal(bill)).toBe(99000);
    const result = computeSplits(99000, bill);
    // Subtotals: a = 20000 + 30000 = 50000, b = 20000, c = 20000 (total 90000).
    // Tax/tip 9000 split 5:2:2 → 5000, 2000, 2000.
    expect(Object.fromEntries(result.map((r) => [r.userId, r.sharePaise]))).toEqual({ a: 55000, b: 22000, c: 22000 });
    expect(sum(result)).toBe(99000);
  });

  it('rejects an amount that does not match the items', () => {
    expect(errorCode(() => computeSplits(100000, bill))).toBe('SPLIT_TOTAL_MISMATCH');
  });

  it('always sums exactly across random bills', () => {
    let seed = 7;
    const rand = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    const people = ['a', 'b', 'c', 'd', 'e'];
    for (let i = 0; i < 500; i += 1) {
      const items = Array.from({ length: 1 + Math.floor(rand() * 6) }, (_, k) => {
        const sharers = people.filter(() => rand() < 0.5);
        return { name: `i${k}`, amountPaise: 1 + Math.floor(rand() * 100000), participantIds: sharers.length ? sharers : ['a'] };
      });
      const input = { type: 'ITEMIZED' as const, items, taxTipPaise: Math.floor(rand() * 5000) };
      const result = computeSplits(itemizedTotal(input), input);
      expect(sum(result)).toBe(itemizedTotal(input));
    }
  });
});

describe('allocateProportionally', () => {
  it('gives ties to the earliest index', () => {
    expect(allocateProportionally(5, [1, 1])).toEqual([3, 2]);
  });
  it('rejects all-zero weights', () => {
    expect(errorCode(() => allocateProportionally(5, [0, 0]))).toBe('INVALID_SPLIT');
  });
});

describe('currency conversion', () => {
  it('converts USD cents to INR paise at a fixed rate', () => {
    // $12.34 at 83.5 = ₹1,030.39
    expect(convertMinor(1234, 'USD', 'INR', '83.5')).toBe(103039);
  });

  it('handles currencies with different minor units', () => {
    // ¥1,000 (no minor unit) at 0.56 INR per yen = ₹560.00
    expect(convertMinor(1000, 'JPY', 'INR', '0.56')).toBe(56000);
    // ₹100.00 at 1.78 yen per rupee = ¥178
    expect(convertMinor(10000, 'INR', 'JPY', '1.78')).toBe(178);
    // 1.000 KWD at 271.25 INR = ₹271.25
    expect(convertMinor(1000, 'KWD', 'INR', '271.25')).toBe(27125);
  });

  it('rounds half up and rejects amounts that round to zero', () => {
    expect(convertMinor(1, 'USD', 'INR', '0.5')).toBe(1);
    expect(errorCode(() => convertMinor(1, 'INR', 'JPY', '0.001'))).toBe('AMOUNT_TOO_SMALL');
  });

  it('formats minor units as decimals', () => {
    expect(minorToDecimal(123456, 'INR')).toBe('1234.56');
    expect(minorToDecimal(-5, 'USD')).toBe('-0.05');
    expect(minorToDecimal(1500, 'JPY')).toBe('1500');
    expect(minorToDecimal(1234, 'KWD')).toBe('1.234');
  });
});

describe('recurring dates', () => {
  it('moves weekly series by seven days', () => {
    expect(nextOccurrence('2026-12-28', 'WEEKLY', 28)).toBe('2027-01-04');
  });

  it('keeps the anchor day for monthly series, clamped to short months', () => {
    expect(nextOccurrence('2026-01-31', 'MONTHLY', 31)).toBe('2026-02-28');
    expect(nextOccurrence('2026-02-28', 'MONTHLY', 31)).toBe('2026-03-31');
    expect(nextOccurrence('2026-12-15', 'MONTHLY', 15)).toBe('2027-01-15');
    expect(nextOccurrence('2028-01-30', 'MONTHLY', 30)).toBe('2028-02-29');
  });
});

describe('account Excel export', () => {
  it('neutralises spreadsheet formulas and writes amounts in the group currency', async () => {
    expect(spreadsheetText('=HYPERLINK("x")')).toBe(`'=HYPERLINK("x")`);
    expect(spreadsheetText('Dinner')).toBe('Dinner');

    const buffer = await buildAccountWorkbook({
      exportedAt: '2026-09-12T00:00:00.000Z',
      profile: {
        name: 'Asha Rao',
        email: 'asha@example.com',
        role: 'CUSTOMER',
        status: 'ACTIVE',
        emailVerifiedAt: null,
        createdAt: new Date('2026-09-01T00:00:00.000Z'),
        lastLoginAt: null,
        upiId: null,
        emailReminders: true,
        weeklySummary: false,
        hasPassword: true,
        googleLinked: false,
      },
      groups: [],
      expenses: [
        {
          expenseDate: new Date('2026-09-12T00:00:00.000Z'),
          groupName: 'Goa Trip',
          description: '=HYPERLINK("x")',
          category: 'FOOD',
          amountMinor: 1000,
          currency: 'INR',
          createdAt: new Date('2026-09-12T00:00:00.000Z'),
        },
      ],
      shares: [],
      settlements: [],
      comments: [],
      receipts: [],
      sessions: [],
      activity: [],
    });

    const workbook = new Workbook();
    await workbook.xlsx.load(buffer as never);
    const expenses = workbook.getWorksheet('Expenses');
    expect(expenses?.getRow(2).getCell(3).value).toBe(`'=HYPERLINK("x")`);
    expect(expenses?.getRow(2).getCell(5).value).toBe(10);
    expect(expenses?.getRow(2).getCell(6).value).toBe('INR');
    expect(workbook.getWorksheet('Profile')?.getColumn(2).values).toContain('asha@example.com');
  });
});

describe('CSV export cells', () => {
  it('quotes commas, quotes and newlines', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
  });

  it('neutralises spreadsheet formulas', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell('@SUM(A1)')).toBe("'@SUM(A1)");
    expect(csvCell(-1234)).toBe('-1234');
  });
});
