import type { User, Wallet } from '@prisma/client';

/** Fields a user may see about their own account. */
export function publicUser(u: User & { wallet?: Wallet | null }) {
  return {
    id: u.id,
    fullName: u.fullName,
    phone: u.phone,
    email: u.email,
    role: u.role,
    status: u.status,
    kycTier: u.kycTier,
    dailyLimit: u.dailyLimit,
    createdAt: u.createdAt,
    wallet: u.wallet ? { id: u.wallet.id, currency: u.wallet.currency, balance: u.wallet.balance } : undefined,
  };
}
