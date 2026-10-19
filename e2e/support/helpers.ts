import { createHmac } from 'node:crypto';
import { type Page, expect } from '@playwright/test';
import { ADMIN_TOTP_SECRET } from './env';

export const DEMO_PASSWORD = 'SplitKharcha2026';
export const demoEmail = (name: string) => `${name}@demo.splitkharcha.com`;

function base32Decode(input: string): Buffer {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of input) {
    value = (value << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** RFC 6238 code for the seeded admin, for the given 30-second step offset. */
export function adminTotp(stepOffset = 0): string {
  return totp(ADMIN_TOTP_SECRET, stepOffset);
}

export function totp(secret: string, stepOffset = 0): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + stepOffset));
  const hmac = createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code = ((hmac[offset]! & 0x7f) << 24) | (hmac[offset + 1]! << 16) | (hmac[offset + 2]! << 8) | hmac[offset + 3]!;
  return String(code % 1_000_000).padStart(6, '0');
}

export async function loginAsCustomer(page: Page, name: string) {
  await page.goto('/login');
  await page.getByLabel('Email').fill(demoEmail(name));
  await page.getByLabel('Password', { exact: true }).fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL(/\/app\/dashboard$/);
}

export async function openGroup(page: Page, groupName: string) {
  await page.goto('/app/groups');
  await page.getByRole('link', { name: new RegExp(groupName) }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: groupName })).toBeVisible();
}
