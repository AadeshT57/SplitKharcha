/** Largest single amount accepted: ₹1 crore. Keeps all sums well inside 32-bit integer columns. */
export const MAX_AMOUNT_PAISE = 1_000_000_000;

export function formatInr(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}₹${Math.floor(abs / 100).toLocaleString('en-IN')}.${String(abs % 100).padStart(2, '0')}`;
}
