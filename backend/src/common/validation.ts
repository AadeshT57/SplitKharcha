import type { Request } from 'express';
import { z, type ZodType } from 'zod';
import { MAX_AMOUNT_PAISE } from '../lib/money.js';

export const parseBody = <T extends ZodType>(schema: T, req: Request): z.infer<T> => schema.parse(req.body ?? {});
export const parseQuery = <T extends ZodType>(schema: T, req: Request): z.infer<T> => schema.parse(req.query);

export const idParam = z.string().min(1).max(64).regex(/^[a-z0-9]+$/i, 'Invalid id');

export function param(req: Request, name: string): string {
  return idParam.parse(req.params[name]);
}

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email({ message: 'Enter a valid email address' }));

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters')
  .max(128, 'Password must be at most 128 characters')
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Password must contain at least one letter and one number');

export const nameSchema = z.string().trim().min(1, 'Name is required').max(80);

export const amountPaiseSchema = z
  .number()
  .int('Amount must be in whole paise')
  .positive('Amount must be greater than zero')
  .max(MAX_AMOUNT_PAISE, 'Amount is too large');

export const isoDateSchema = z.iso.date('Use YYYY-MM-DD');

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const idempotencyKeySchema = z.string().min(8).max(100).regex(/^[A-Za-z0-9_-]+$/);

export function readIdempotencyKey(req: Request): string | null {
  const raw = req.get('Idempotency-Key');
  return raw ? idempotencyKeySchema.parse(raw) : null;
}
