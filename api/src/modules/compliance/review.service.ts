import type { Request } from 'express';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { HttpError, notFound } from '../../lib/http';
import { settleTransfer } from '../transfers/settle.service';

/**
 * Loads a held transfer and enforces the review rules (fix for V07):
 *  - state machine: only PENDING_REVIEW can be approved or rejected;
 *  - maker-checker: the officer may not be the sender or the recipient.
 */
async function reviewable(req: Request, transferId: number) {
  const t = await prisma.transfer.findUnique({
    where: { id: transferId },
    include: { senderWallet: { select: { userId: true } }, recipientWallet: { select: { userId: true } } },
  });
  if (!t) throw notFound('Transfer not found');
  if (t.status !== 'PENDING_REVIEW') throw new HttpError(409, `Transfer is ${t.status}; only transfers awaiting review can be decided`);
  if (t.senderWallet.userId === req.user!.id || t.recipientWallet.userId === req.user!.id) {
    await audit(req, 'REVIEW_CONFLICT_BLOCKED', { targetType: 'transfer', targetId: transferId });
    throw new HttpError(403, 'You are a party to this transfer. Another officer must review it.');
  }
  return t;
}

export async function approveTransfer(req: Request, transferId: number, reason?: string) {
  const t = await reviewable(req, transferId);
  // Conditional update: two officers clicking at once cannot both approve.
  const claimed = await prisma.transfer.updateMany({
    where: { id: transferId, status: 'PENDING_REVIEW' },
    data: { status: 'APPROVED', reviewedById: req.user!.id, reviewReason: reason ?? null },
  });
  if (claimed.count !== 1) throw new HttpError(409, 'Transfer was decided by someone else');
  const settled = await settleTransfer(transferId, 'APPROVED');
  await audit(req, 'TRANSFER_APPROVED', { targetType: 'transfer', targetId: transferId, metadata: { amount: t.amount.toFixed(2) } });
  return settled;
}

export async function rejectTransfer(req: Request, transferId: number, reason: string) {
  await reviewable(req, transferId);
  const claimed = await prisma.transfer.updateMany({
    where: { id: transferId, status: 'PENDING_REVIEW' },
    data: { status: 'REJECTED', reviewedById: req.user!.id, reviewReason: reason },
  });
  if (claimed.count !== 1) throw new HttpError(409, 'Transfer was decided by someone else');
  await audit(req, 'TRANSFER_REJECTED', { targetType: 'transfer', targetId: transferId, metadata: { reason } });
  return prisma.transfer.findUniqueOrThrow({ where: { id: transferId } });
}
