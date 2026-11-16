import { Router } from 'express';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { badRequest, notFound } from '../../common/errors.js';
import { authOf, membershipOf, requireGroupPermission, requireWritableGroup } from '../../common/middleware/auth.js';
import { limiters } from '../../common/middleware/rateLimit.js';
import { param, parseBody } from '../../common/validation.js';
import { generateToken, hashToken } from '../../lib/crypto.js';
import { prisma } from '../../lib/prisma.js';
import { AuditActions, audit } from '../audit/audit.service.js';
import { getSettings } from '../settings/settings.service.js';
import { claimGuest } from '../groups/claimGuest.js';

// Mounted at /groups/:groupId/invitations (membership already verified).
export const groupInvitationsRouter = Router({ mergeParams: true });
groupInvitationsRouter.use(requireGroupPermission('invitations.manage'));

groupInvitationsRouter.get('/', async (req, res) => {
  const { groupId } = membershipOf(req);
  const invitations = await prisma.invitation.findMany({
    where: { groupId, revokedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true, expiresAt: true, maxUses: true, useCount: true, createdAt: true, invitedBy: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ invitations: invitations.filter((i) => i.useCount < i.maxUses) });
});

const createSchema = z.object({ maxUses: z.number().int().min(1).max(50).default(10) });

groupInvitationsRouter.post('/', limiters.invitations, requireWritableGroup, async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const { maxUses } = parseBody(createSchema, req);
  const settings = await getSettings();

  const token = generateToken();
  const invitation = await prisma.$transaction(async (tx) => {
    const created = await tx.invitation.create({
      data: {
        groupId,
        invitedById: auth.user.id,
        tokenHash: hashToken(token),
        maxUses,
        expiresAt: new Date(Date.now() + settings.invitationExpiryDays * 24 * 60 * 60 * 1000),
      },
      select: { id: true, expiresAt: true, maxUses: true, useCount: true, createdAt: true },
    });
    await audit({ action: AuditActions.INVITATION_CREATED, actorId: auth.user.id, entityType: 'invitation', entityId: created.id, metadata: { groupId }, req }, tx);
    return created;
  });

  // The raw token is returned exactly once; only its hash is stored.
  res.status(201).json({ invitation, inviteUrl: `${env.APP_URL}/invite?token=${encodeURIComponent(token)}` });
});

groupInvitationsRouter.delete('/:invitationId', async (req, res) => {
  const auth = authOf(req);
  const { groupId } = membershipOf(req);
  const invitationId = param(req, 'invitationId');
  const result = await prisma.invitation.updateMany({
    where: { id: invitationId, groupId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (result.count === 0) throw notFound('Invitation not found');
  await audit({ action: AuditActions.INVITATION_REVOKED, actorId: auth.user.id, entityType: 'invitation', entityId: invitationId, metadata: { groupId }, req });
  res.status(204).end();
});

// Mounted at /invitations for the invitee.
export const invitationsRouter = Router();

const tokenSchema = z.object({ token: z.string().min(20).max(200) });

async function findUsableInvitation(token: string) {
  const invitation = await prisma.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    select: {
      id: true,
      groupId: true,
      expiresAt: true,
      maxUses: true,
      useCount: true,
      revokedAt: true,
      placeholderUserId: true,
      group: { select: { name: true, archivedAt: true, _count: { select: { members: true } } } },
      invitedBy: { select: { name: true } },
    },
  });
  if (!invitation || invitation.revokedAt || invitation.expiresAt <= new Date() || invitation.useCount >= invitation.maxUses || invitation.group.archivedAt) {
    throw badRequest('INVITATION_INVALID', 'This invitation link is invalid or has expired. Ask for a new one.');
  }
  return invitation;
}

invitationsRouter.post('/preview', limiters.tokenConsume, async (req, res) => {
  const auth = authOf(req);
  const { token } = parseBody(tokenSchema, req);
  const invitation = await findUsableInvitation(token);
  const alreadyMember = await prisma.groupMember.findUnique({
    where: { groupId_userId: { groupId: invitation.groupId, userId: auth.user.id } },
    select: { userId: true },
  });
  res.json({
    invitation: {
      groupName: invitation.group.name,
      invitedBy: invitation.invitedBy.name,
      memberCount: invitation.group._count.members,
      expiresAt: invitation.expiresAt,
      alreadyMember: alreadyMember !== null,
      groupId: alreadyMember ? invitation.groupId : null,
    },
  });
});

invitationsRouter.post('/accept', limiters.tokenConsume, async (req, res) => {
  const auth = authOf(req);
  const { token } = parseBody(tokenSchema, req);
  const invitation = await findUsableInvitation(token);

  const groupId = await prisma.$transaction(async (tx) => {
    const existing = await tx.groupMember.findUnique({
      where: { groupId_userId: { groupId: invitation.groupId, userId: auth.user.id } },
    });
    if (existing) {
      if (invitation.placeholderUserId) await claimGuest(tx, invitation.groupId, invitation.placeholderUserId, auth.user.id);
      return invitation.groupId;
    }

    // Atomic claim of one use: concurrent accepts cannot exceed maxUses.
    const claimed = await tx.invitation.updateMany({
      where: { id: invitation.id, revokedAt: null, expiresAt: { gt: new Date() }, useCount: { lt: invitation.maxUses } },
      data: { useCount: { increment: 1 } },
    });
    if (claimed.count !== 1) {
      throw badRequest('INVITATION_INVALID', 'This invitation link is invalid or has expired. Ask for a new one.');
    }
    await tx.groupMember.create({ data: { groupId: invitation.groupId, userId: auth.user.id, role: 'MEMBER' } });
    if (invitation.placeholderUserId) await claimGuest(tx, invitation.groupId, invitation.placeholderUserId, auth.user.id);
    await audit(
      { action: AuditActions.INVITATION_ACCEPTED, actorId: auth.user.id, entityType: 'invitation', entityId: invitation.id, metadata: { groupId: invitation.groupId }, req },
      tx,
    );
    return invitation.groupId;
  });

  res.json({ groupId });
});
