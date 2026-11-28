import { Prisma } from '@prisma/client';
import { config } from '../../config';

/**
 * Decides whether an OTP-confirmed transfer must wait for compliance review.
 *
 * VULN: V18 — looks only at this one transfer. A sender who splits PKR 1,000,000 into ten
 * transfers of PKR 99,000 to the same recipient never reaches the review queue
 * (structuring). There is no rolling 24-hour aggregate per sender/recipient pair.
 */
export function needsReview(amount: Prisma.Decimal): boolean {
  return amount.greaterThan(config.reviewThreshold);
}
