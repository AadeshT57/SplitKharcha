import ExcelJS from 'exceljs';
import type { Workbook } from 'exceljs';
import { exponentOf, minorToDecimal } from '../../lib/currency.js';

// Static default import: exceljs is CommonJS, and Node exposes it as the default.
// A createRequire() call is invisible to Vercel's file tracer, so the deployed function
// omitted the package and crashed on startup with "Cannot find module 'exceljs'".

/** Neutralises values Excel would treat as formulas. */
export function spreadsheetText(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

type Money = { amountMinor: number; currency: string };
type Cell = string | number | null | Money;

export type AccountExportData = {
  exportedAt: string;
  profile: {
    name: string;
    email: string;
    role: string;
    status: string;
    emailVerifiedAt: Date | null;
    createdAt: Date;
    lastLoginAt: Date | null;
    upiId: string | null;
    emailReminders: boolean;
    weeklySummary: boolean;
    hasPassword: boolean;
    googleLinked: boolean;
  };
  groups: Array<{ name: string; currency: string; role: string; joinedAt: Date; archived: boolean }>;
  expenses: Array<{
    expenseDate: Date;
    groupName: string;
    description: string;
    category: string | null;
    amountMinor: number;
    currency: string;
    createdAt: Date;
  }>;
  shares: Array<{ expenseDate: Date; groupName: string; description: string; shareMinor: number; currency: string }>;
  settlements: Array<{
    settledOn: Date;
    groupName: string;
    from: string;
    to: string;
    amountMinor: number;
    currency: string;
    status: string;
    method: string;
    reference: string | null;
    note: string | null;
  }>;
  comments: Array<{ createdAt: Date; body: string }>;
  receipts: Array<{ createdAt: Date; fileName: string; contentType: string; sizeBytes: number }>;
  sessions: Array<{
    createdAt: Date;
    lastActiveAt: Date;
    revokedAt: Date | null;
    ipAddress: string | null;
    userAgent: string | null;
  }>;
  activity: Array<{ action: string; createdAt: Date; ipAddress: string | null }>;
};

function isMoney(value: Cell): value is Money {
  return typeof value === 'object' && value !== null && 'amountMinor' in value;
}

function text(value: string | null | undefined): string | null {
  if (!value) return null;
  return spreadsheetText(value);
}

function day(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function stamp(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function yesNo(value: boolean): string {
  return value ? 'Yes' : 'No';
}

function addTable(workbook: Workbook, name: string, headers: string[], rows: Cell[][]): void {
  const sheet = workbook.addWorksheet(name);
  const headerRow = sheet.addRow(headers);
  headerRow.font = { bold: true };
  for (const row of rows) {
    const added = sheet.addRow(row.map((value) => (isMoney(value) ? null : value)));
    row.forEach((value, index) => {
      if (!isMoney(value)) return;
      const cell = added.getCell(index + 1);
      const exp = exponentOf(value.currency);
      cell.value = Number(minorToDecimal(value.amountMinor, value.currency));
      cell.numFmt = exp === 0 ? '#,##0' : exp === 3 ? '#,##0.000' : '#,##0.00';
    });
  }
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  if (headers.length > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: Math.max(1, rows.length + 1), column: headers.length },
    };
  }
  headers.forEach((header, index) => {
    let width = header.length;
    for (const row of rows) {
      const value = row[index];
      const length = value === null || value === undefined || isMoney(value) ? minorWidth(value) : String(value).length;
      if (length > width) width = length;
    }
    sheet.getColumn(index + 1).width = Math.min(48, Math.max(14, width + 2));
  });
}

function minorWidth(value: Cell | undefined): number {
  if (!value || !isMoney(value)) return 0;
  return minorToDecimal(value.amountMinor, value.currency).length;
}

/** Personal data as an .xlsx workbook. Secrets such as password hashes are never included. */
export async function buildAccountWorkbook(data: AccountExportData): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'SplitKharcha';
  workbook.created = new Date(data.exportedAt);

  const profile = data.profile;
  addTable(workbook, 'About', ['Field', 'Value'], [
    ['Exported at', data.exportedAt],
    ['Amounts', 'Shown in each group\'s currency. For example, 1000 paise is 10.00 INR.'],
    ['Receipts', 'This file lists receipts you uploaded. The image files themselves are not included.'],
  ]);
  addTable(workbook, 'Profile', ['Field', 'Value'], [
    ['Name', text(profile.name)],
    ['Email', text(profile.email)],
    ['Role', profile.role],
    ['Status', profile.status],
    ['Email verified', stamp(profile.emailVerifiedAt)],
    ['Created', stamp(profile.createdAt)],
    ['Last login', stamp(profile.lastLoginAt)],
    ['UPI ID', text(profile.upiId)],
    ['Payment reminders', yesNo(profile.emailReminders)],
    ['Weekly summary', yesNo(profile.weeklySummary)],
    ['Password set', yesNo(profile.hasPassword)],
    ['Google linked', yesNo(profile.googleLinked)],
  ]);
  addTable(
    workbook,
    'Groups',
    ['Name', 'Currency', 'Your role', 'Joined', 'Archived'],
    data.groups.map((group) => [text(group.name), group.currency, group.role, day(group.joinedAt), yesNo(group.archived)]),
  );
  addTable(
    workbook,
    'Expenses',
    ['Date', 'Group', 'Description', 'Category', 'Amount', 'Currency', 'Recorded'],
    data.expenses.map((expense) => [
      day(expense.expenseDate),
      text(expense.groupName),
      text(expense.description),
      text(expense.category),
      { amountMinor: expense.amountMinor, currency: expense.currency },
      expense.currency,
      stamp(expense.createdAt),
    ]),
  );
  addTable(
    workbook,
    'Shares',
    ['Date', 'Group', 'Description', 'Your share', 'Currency'],
    data.shares.map((share) => [
      day(share.expenseDate),
      text(share.groupName),
      text(share.description),
      { amountMinor: share.shareMinor, currency: share.currency },
      share.currency,
    ]),
  );
  addTable(
    workbook,
    'Settlements',
    ['Date', 'Group', 'From', 'To', 'Amount', 'Currency', 'Status', 'Method', 'Reference', 'Note'],
    data.settlements.map((settlement) => [
      day(settlement.settledOn),
      text(settlement.groupName),
      text(settlement.from),
      text(settlement.to),
      { amountMinor: settlement.amountMinor, currency: settlement.currency },
      settlement.currency,
      settlement.status,
      settlement.method,
      text(settlement.reference),
      text(settlement.note),
    ]),
  );
  addTable(
    workbook,
    'Comments',
    ['Date', 'Comment'],
    data.comments.map((comment) => [stamp(comment.createdAt), text(comment.body)]),
  );
  addTable(
    workbook,
    'Receipts',
    ['Date', 'File name', 'Type', 'Size (bytes)'],
    data.receipts.map((receipt) => [stamp(receipt.createdAt), text(receipt.fileName), receipt.contentType, receipt.sizeBytes]),
  );
  addTable(
    workbook,
    'Sessions',
    ['Started', 'Last active', 'Signed out', 'IP address', 'Browser'],
    data.sessions.map((session) => [
      stamp(session.createdAt),
      stamp(session.lastActiveAt),
      stamp(session.revokedAt),
      text(session.ipAddress),
      text(session.userAgent),
    ]),
  );
  addTable(
    workbook,
    'Activity',
    ['Date', 'Action', 'IP address'],
    data.activity.map((entry) => [stamp(entry.createdAt), entry.action, text(entry.ipAddress)]),
  );

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
