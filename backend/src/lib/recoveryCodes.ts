import { createHmac, randomInt } from 'node:crypto';
import { env } from '../config/env.js';

export const RECOVERY_CODE_COUNT = 10;

// No 0/O, 1/I/L: codes are read off paper and typed by hand.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const GROUP = 5;

const hashKey = createHmac('sha256', Buffer.from(env.MFA_ENCRYPTION_KEY, 'hex')).update('mfa-recovery-codes').digest();

/** Formatted as XXXXX-XXXXX (about 49 bits each). Shown to the user once, never stored. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    const chars = Array.from({ length: GROUP * 2 }, () => ALPHABET[randomInt(ALPHABET.length)]!).join('');
    return `${chars.slice(0, GROUP)}-${chars.slice(GROUP)}`;
  });
}

/** Accepts any letter case, spaces and hyphens; returns null for input that cannot be a code. */
export function normalizeRecoveryCode(input: string): string | null {
  const compact = input.toUpperCase().replace(/[\s-]/g, '');
  return compact.length === GROUP * 2 && [...compact].every((c) => ALPHABET.includes(c)) ? compact : null;
}

/** Keyed so a database leak alone does not allow offline guessing. */
export function hashRecoveryCode(normalized: string): string {
  return createHmac('sha256', hashKey).update(normalized, 'utf8').digest('hex');
}
