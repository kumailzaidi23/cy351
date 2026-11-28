import type { Request } from 'express';
import { prisma } from '../../db';
import { audit } from '../../lib/audit';
import { notFound } from '../../lib/http';
import { settleTransfer } from '../transfers/settle.service';

/**
 * Approves a transfer held for review and settles it.
 *
 * VULN: V07 — context-based access control is missing. The router only checks that the
 * caller has the compliance role. There is no maker-checker rule (an officer can approve a
 * transfer they sent or will receive) and no state check (a REJECTED, CANCELLED or
 * PENDING_OTP transfer can be "approved" and money moves without the OTP or a fresh review).
 */
export async function approveTransfer(req: Request, transferId: number, reason?: string) {
  const t = await prisma.transfer.findUnique({ where: { id: transferId } });
  if (!t) throw notFound('Transfer not found');
  await prisma.transfer.update({
    where: { id: transferId },
    data: { status: 'APPROVED', reviewedById: req.user!.id, reviewReason: reason ?? null },
  });
  const settled = await settleTransfer(transferId);
  await audit(req, 'TRANSFER_APPROVED', { targetType: 'transfer', targetId: transferId, metadata: { previousStatus: t.status, amount: t.amount.toFixed(2) } });
  return settled;
}

export async function rejectTransfer(req: Request, transferId: number, reason: string) {
  const t = await prisma.transfer.findUnique({ where: { id: transferId } });
  if (!t) throw notFound('Transfer not found');
  const rejected = await prisma.transfer.update({
    where: { id: transferId },
    data: { status: 'REJECTED', reviewedById: req.user!.id, reviewReason: reason },
  });
  await audit(req, 'TRANSFER_REJECTED', { targetType: 'transfer', targetId: transferId, metadata: { previousStatus: t.status, reason } });
  return rejected;
}
