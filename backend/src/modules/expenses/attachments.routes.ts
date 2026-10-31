import { createHash } from 'node:crypto';
import express, { Router } from 'express';
import { badRequest, forbidden, notFound } from '../../common/errors.js';
import { authOf, membershipOf, requireWritableGroup } from '../../common/middleware/auth.js';
import { limiters } from '../../common/middleware/rateLimit.js';
import { groupRoleHasPermission } from '../../common/permissions.js';
import { param } from '../../common/validation.js';
import { prisma } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { lockWritableGroup } from '../groups/groupLock.js';

export const attachmentsRouter = Router({ mergeParams: true });

// Below Vercel's 4.5 MB request-body cap for serverless functions.
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_EXPENSE = 5;

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
type AllowedType = (typeof ALLOWED_TYPES)[number];

/** Identifies the file from its leading bytes; the declared Content-Type is never trusted alone. */
export function sniffContentType(data: Buffer): AllowedType | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  if (data.length >= 5 && data.toString('latin1', 0, 5) === '%PDF-') return 'application/pdf';
  return null;
}

function cleanFileName(raw: string | undefined, type: AllowedType): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(raw ?? '');
  } catch {
    decoded = '';
  }
  // Drop any path, control characters and characters that are awkward in headers.
  const name = [...(decoded.split(/[\\/]/).pop() ?? '')]
    .filter((ch) => ch.charCodeAt(0) > 0x1f && ch.charCodeAt(0) !== 0x7f && !'"<>|:*?'.includes(ch))
    .join('')
    .trim()
    .slice(0, 120);
  const extension = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'application/pdf': '.pdf' }[type];
  return name || `receipt${extension}`;
}

const attachmentSelect = {
  id: true,
  fileName: true,
  contentType: true,
  sizeBytes: true,
  createdAt: true,
  uploadedBy: { select: { id: true, name: true } },
} as const;

async function loadExpense(groupId: string, expenseId: string) {
  const expense = await prisma.expense.findFirst({ where: { id: expenseId, groupId }, select: { id: true, createdById: true, paidById: true } });
  if (!expense) throw notFound('Expense not found');
  return expense;
}

attachmentsRouter.get('/', async (req, res) => {
  const { groupId } = membershipOf(req);
  const expense = await loadExpense(groupId, param(req, 'expenseId'));
  const attachments = await prisma.expenseAttachment.findMany({
    where: { expenseId: expense.id },
    select: attachmentSelect,
    orderBy: { createdAt: 'asc' },
  });
  res.json({ attachments });
});

attachmentsRouter.post(
  '/',
  limiters.uploads,
  requireWritableGroup,
  express.raw({ type: [...ALLOWED_TYPES], limit: MAX_ATTACHMENT_BYTES }),
  async (req, res) => {
    const auth = authOf(req);
    const membership = membershipOf(req);
    const expense = await loadExpense(membership.groupId, param(req, 'expenseId'));

    const mayUpload =
      expense.createdById === auth.user.id || expense.paidById === auth.user.id || groupRoleHasPermission(membership.role, 'expense.manageAny');
    if (!mayUpload) throw forbidden('Only the payer, the person who added this expense or a group owner can add receipts');

    const data = req.body as unknown;
    if (!Buffer.isBuffer(data) || data.length === 0) {
      throw badRequest('INVALID_FILE', 'Upload a JPEG, PNG, WebP image or a PDF (max 4 MB)');
    }
    const declared = (req.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
    const sniffed = sniffContentType(data);
    if (!sniffed || sniffed !== declared) {
      throw badRequest('INVALID_FILE', 'The file content does not match a JPEG, PNG, WebP image or PDF');
    }

    const attachment = await prisma.$transaction(async (tx) => {
      await lockWritableGroup(tx, membership.groupId);
      const count = await tx.expenseAttachment.count({ where: { expenseId: expense.id } });
      if (count >= MAX_ATTACHMENTS_PER_EXPENSE) {
        throw badRequest('TOO_MANY_ATTACHMENTS', `An expense can have at most ${MAX_ATTACHMENTS_PER_EXPENSE} receipts`);
      }
      const created = await tx.expenseAttachment.create({
        data: {
          expenseId: expense.id,
          uploadedById: auth.user.id,
          fileName: cleanFileName(req.get('x-file-name'), sniffed),
          contentType: sniffed,
          sizeBytes: data.length,
          sha256: createHash('sha256').update(data).digest('hex'),
          data: new Uint8Array(data),
        },
        select: attachmentSelect,
      });
      await audit(
        { action: AuditActions.ATTACHMENT_ADDED, actorId: auth.user.id, entityType: 'expense', entityId: expense.id, groupId: membership.groupId, req },
        tx,
      );
      return created;
    });
    res.status(201).json({ attachment });
  },
);

attachmentsRouter.get('/:attachmentId/file', async (req, res) => {
  const { groupId } = membershipOf(req);
  const expense = await loadExpense(groupId, param(req, 'expenseId'));
  const file = await prisma.expenseAttachment.findFirst({
    where: { id: param(req, 'attachmentId'), expenseId: expense.id },
    select: { fileName: true, contentType: true, data: true },
  });
  if (!file) throw notFound('Receipt not found');

  const isImage = file.contentType.startsWith('image/');
  const encodedName = encodeURIComponent(file.fileName);
  res.setHeader('Content-Type', file.contentType);
  res.setHeader('Content-Disposition', `${isImage ? 'inline' : 'attachment'}; filename="receipt"; filename*=UTF-8''${encodedName}`);
  // Opened directly, the file renders in a sandbox with no script or network access.
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(Buffer.from(file.data));
});

attachmentsRouter.delete('/:attachmentId', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const expense = await loadExpense(membership.groupId, param(req, 'expenseId'));
  const attachmentId = param(req, 'attachmentId');

  await prisma.$transaction(async (tx) => {
    await lockWritableGroup(tx, membership.groupId);
    const existing = await tx.expenseAttachment.findFirst({ where: { id: attachmentId, expenseId: expense.id }, select: { uploadedById: true } });
    if (!existing) throw notFound('Receipt not found');
    const allowed =
      existing.uploadedById === auth.user.id ||
      expense.createdById === auth.user.id ||
      groupRoleHasPermission(membership.role, 'expense.manageAny');
    if (!allowed) throw forbidden('Only the uploader, the person who added this expense or a group owner can remove receipts');
    await tx.expenseAttachment.delete({ where: { id: attachmentId } });
    await audit(
      { action: AuditActions.ATTACHMENT_REMOVED, actorId: auth.user.id, entityType: 'expense', entityId: expense.id, groupId: membership.groupId, req },
      tx,
    );
  });
  res.status(204).end();
});
