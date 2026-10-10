import { env } from '../config/env.js';

/** Today's calendar date (YYYY-MM-DD) in the app's time zone, so "today" matches what users see. */
export function todayIso(now: Date = new Date()): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: env.APP_TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export const isoOf = (d: Date): string => d.toISOString().slice(0, 10);
export const dateOf = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

/** Next occurrence after `iso`. Monthly series keep their anchor day, clamped to short months. */
export function nextOccurrence(iso: string, frequency: 'WEEKLY' | 'MONTHLY', anchorDay: number): string {
  const d = dateOf(iso);
  if (frequency === 'WEEKLY') {
    d.setUTCDate(d.getUTCDate() + 7);
    return isoOf(d);
  }
  const year = d.getUTCFullYear() + (d.getUTCMonth() === 11 ? 1 : 0);
  const month = (d.getUTCMonth() + 1) % 12;
  return isoOf(new Date(Date.UTC(year, month, Math.min(anchorDay, daysInMonth(year, month)))));
}
