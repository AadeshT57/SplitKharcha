import { Router } from 'express';
import { z } from 'zod';
import { forbidden, notFound } from '../../common/errors.js';
import { authOf, membershipOf, requireWritableGroup } from '../../common/middleware/auth.js';
import { limiters } from '../../common/middleware/rateLimit.js';
import { groupRoleHasPermission } from '../../common/permissions.js';
import { param, parseBody } from '../../common/validation.js';
import { prisma } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';

export const commentsRouter = Router({ mergeParams: true });

const commentSelect = {
  id: true,
  body: true,
  createdAt: true,
  author: { select: { id: true, name: true } },
} as const;

async function loadExpenseId(groupId: string, expenseId: string): Promise<string> {
  const expense = await prisma.expense.findFirst({ where: { id: expenseId, groupId }, select: { id: true } });
  if (!expense) throw notFound('Expense not found');
  return expense.id;
}

commentsRouter.get('/', async (req, res) => {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const expenseId = await loadExpenseId(membership.groupId, param(req, 'expenseId'));
  const comments = await prisma.expenseComment.findMany({ where: { expenseId }, select: commentSelect, orderBy: { createdAt: 'asc' }, take: 200 });
  res.json({
    comments: comments.map((c) => ({
      ...c,
      canDelete: !membership.archived && (c.author.id === auth.user.id || groupRoleHasPermission(membership.role, 'expense.manageAny')),
    })),
  });
});

const commentBodySchema = z.object({ body: z.string().trim().min(1, 'Write a comment').max(1000) });

commentsRouter.post('/', limiters.comments, requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const expenseId = await loadExpenseId(membership.groupId, param(req, 'expenseId'));
  const { body } = parseBody(commentBodySchema, req);

  const comment = await prisma.$transaction(async (tx) => {
    const created = await tx.expenseComment.create({ data: { expenseId, authorId: auth.user.id, body }, select: commentSelect });
    await audit({ action: AuditActions.COMMENT_ADDED, actorId: auth.user.id, entityType: 'expense', entityId: expenseId, groupId: membership.groupId, req }, tx);
    return created;
  });
  res.status(201).json({ comment: { ...comment, canDelete: true } });
});

commentsRouter.delete('/:commentId', requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const membership = membershipOf(req);
  const expenseId = await loadExpenseId(membership.groupId, param(req, 'expenseId'));
  const commentId = param(req, 'commentId');

  const existing = await prisma.expenseComment.findFirst({ where: { id: commentId, expenseId }, select: { authorId: true } });
  if (!existing) throw notFound('Comment not found');
  if (existing.authorId !== auth.user.id && !groupRoleHasPermission(membership.role, 'expense.manageAny')) {
    throw forbidden('Only the author or a group owner can delete this comment');
  }
  await prisma.$transaction(async (tx) => {
    await tx.expenseComment.delete({ where: { id: commentId } });
    await audit({ action: AuditActions.COMMENT_DELETED, actorId: auth.user.id, entityType: 'expense', entityId: expenseId, groupId: membership.groupId, req }, tx);
  });
  res.status(204).end();
});
