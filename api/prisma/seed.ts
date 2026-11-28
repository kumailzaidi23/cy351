/**
 * Idempotent lab seed. All people, phone numbers, CNICs and IBANs are fictitious.
 * Every account's password is SEED_PASSWORD.
 */
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { Prisma, PrismaClient, type KycDocType, type Role, type UserStatus } from '@prisma/client';

const prisma = new PrismaClient();
export const SEED_PASSWORD = 'Finora@2026';

const D = (v: number | string) => new Prisma.Decimal(v);
const daysAgo = (d: number, h = 10) => new Date(Date.now() - d * 86_400_000 + (h - 10) * 3_600_000);

interface SeedUser {
  key: string;
  fullName: string;
  phone: string;
  email: string;
  cnic: string;
  role: Role;
  status: UserStatus;
  kycTier: number;
  dailyLimit: number;
  opening: number;
  merchant?: { businessName: string; payoutIban: string; websiteUrl: string };
}

const users: SeedUser[] = [
  { key: 'admin', fullName: 'Sana Malik', phone: '03000000001', email: 'admin@finora.local', cnic: '35202-1000001-1', role: 'admin', status: 'ACTIVE', kycTier: 2, dailyLimit: 500_000, opening: 0 },
  { key: 'compliance', fullName: 'Hamza Qureshi', phone: '03000000002', email: 'compliance@finora.local', cnic: '35202-1000002-3', role: 'compliance', status: 'ACTIVE', kycTier: 2, dailyLimit: 500_000, opening: 15_000 },
  {
    key: 'merchant', fullName: 'Bilal Ahmed', phone: '03000000003', email: 'merchant@finora.local', cnic: '35202-1000003-5', role: 'merchant', status: 'ACTIVE', kycTier: 2, dailyLimit: 1_000_000, opening: 300_000,
    merchant: { businessName: 'Bilal Chai Corner', payoutIban: 'PK36SCBL0000001123456702', websiteUrl: 'https://bilalchai.example' },
  },
  { key: 'ayesha', fullName: 'Ayesha Khan', phone: '03001234567', email: 'ayesha@example.pk', cnic: '35202-2345678-2', role: 'customer', status: 'ACTIVE', kycTier: 2, dailyLimit: 500_000, opening: 600_000 },
  { key: 'usman', fullName: 'Usman Tariq', phone: '03111234567', email: 'usman@example.pk', cnic: '61101-3456789-5', role: 'customer', status: 'ACTIVE', kycTier: 1, dailyLimit: 100_000, opening: 40_000 },
  { key: 'fatima', fullName: 'Fatima Raza', phone: '03211234567', email: 'fatima@example.pk', cnic: '42101-4567890-4', role: 'customer', status: 'ACTIVE', kycTier: 1, dailyLimit: 100_000, opening: 12_500 },
  { key: 'ali', fullName: 'Ali Hassan', phone: '03331234567', email: 'ali@example.pk', cnic: '37405-5678901-7', role: 'customer', status: 'PENDING_KYC', kycTier: 0, dailyLimit: 25_000, opening: 0 },
];

// [from, to, amount, memo, status, daysAgo]
const transfers: Array<[string, string, number, string, 'SETTLED' | 'PENDING_REVIEW' | 'CANCELLED', number]> = [
  ['ayesha', 'usman', 5_000, 'Rent share - flat 4B', 'SETTLED', 8],
  ['usman', 'merchant', 850, 'Chai and samosa for the office', 'SETTLED', 7],
  ['fatima', 'ayesha', 2_000, 'Eid gift', 'SETTLED', 6],
  ['ayesha', 'merchant', 1_200, 'Catering advance', 'SETTLED', 5],
  ['usman', 'fatima', 3_000, 'Books', 'CANCELLED', 4],
  ['merchant', 'usman', 300, 'Refund - wrong order', 'SETTLED', 3],
  ['ayesha', 'fatima', 150_000, 'Wedding hall booking', 'PENDING_REVIEW', 1],
];

async function main() {
  if ((await prisma.user.count()) > 0) {
    console.log('seed: data already present, skipping');
    return;
  }
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10);
  const wallets = new Map<string, { walletId: number; name: string }>();

  for (const u of users) {
    const created = await prisma.user.create({
      data: {
        fullName: u.fullName, phone: u.phone, email: u.email, cnic: u.cnic, passwordHash,
        role: u.role, status: u.status, kycTier: u.kycTier, dailyLimit: D(u.dailyLimit),
        createdAt: daysAgo(12),
        wallet: { create: { balance: D(u.opening), createdAt: daysAgo(12) } },
        merchant: u.merchant ? { create: u.merchant } : undefined,
      },
      include: { wallet: true },
    });
    wallets.set(u.key, { walletId: created.wallet!.id, name: u.fullName });
    if (u.opening > 0) {
      await prisma.ledgerEntry.create({
        data: { walletId: created.wallet!.id, direction: 'CREDIT', amount: D(u.opening), balanceAfter: D(u.opening), description: 'Opening balance (bank top-up)', createdAt: daysAgo(10) },
      });
    }
  }

  for (const [from, to, amount, memo, status, ago] of transfers) {
    const s = wallets.get(from)!;
    const r = wallets.get(to)!;
    const at = daysAgo(ago, 9 + (ago % 8));
    await prisma.$transaction(async (tx) => {
      const t = await tx.transfer.create({
        data: { senderWalletId: s.walletId, recipientWalletId: r.walletId, amount: D(amount), memo, status, createdAt: at, settledAt: status === 'SETTLED' ? at : null },
      });
      if (status !== 'SETTLED') return;
      const debited = await tx.wallet.update({ where: { id: s.walletId }, data: { balance: { decrement: D(amount) } } });
      const credited = await tx.wallet.update({ where: { id: r.walletId }, data: { balance: { increment: D(amount) } } });
      await tx.ledgerEntry.createMany({
        data: [
          { walletId: s.walletId, transferId: t.id, direction: 'DEBIT', amount: D(amount), balanceAfter: debited.balance, description: `Transfer to ${r.name}`, createdAt: at },
          { walletId: r.walletId, transferId: t.id, direction: 'CREDIT', amount: D(amount), balanceAfter: credited.balance, description: `Transfer from ${s.name}`, createdAt: at },
        ],
      });
    });
  }

  // ---- Phase 2 modules: merchant payment link + one paid order, voucher, KYC documents ----
  const merchant = await prisma.merchantProfile.findFirstOrThrow({ include: { user: { include: { wallet: true } } } });
  const link = await prisma.paymentLink.create({
    data: { merchantId: merchant.id, code: 'chai-catering', amount: D(10_000), description: 'Office catering - 40 cups + samosas', createdAt: daysAgo(3) },
  });
  const ayesha = wallets.get('ayesha')!;
  const payAt = daysAgo(2, 13);
  await prisma.$transaction(async (tx) => {
    const t = await tx.transfer.create({
      data: { kind: 'PAYMENT', senderWalletId: ayesha.walletId, recipientWalletId: merchant.user.wallet!.id, amount: D(10_000), memo: link.description, status: 'SETTLED', createdAt: payAt, settledAt: payAt },
    });
    const debited = await tx.wallet.update({ where: { id: ayesha.walletId }, data: { balance: { decrement: D(10_000) } } });
    const credited = await tx.wallet.update({ where: { id: merchant.user.wallet!.id }, data: { balance: { increment: D(10_000) } } });
    await tx.ledgerEntry.createMany({
      data: [
        { walletId: ayesha.walletId, transferId: t.id, direction: 'DEBIT', amount: D(10_000), balanceAfter: debited.balance, description: `Payment to ${merchant.businessName}`, createdAt: payAt },
        { walletId: merchant.user.wallet!.id, transferId: t.id, direction: 'CREDIT', amount: D(10_000), balanceAfter: credited.balance, description: 'Payment from Ayesha Khan', createdAt: payAt },
      ],
    });
    await tx.payment.create({ data: { linkId: link.id, merchantId: merchant.id, payerId: (await tx.wallet.findUniqueOrThrow({ where: { id: ayesha.walletId } })).userId, transferId: t.id, amount: D(10_000), createdAt: payAt } });
  });
  await prisma.voucher.create({ data: { code: 'CHAI20', percent: 20, maxCashback: D(500), firstNPayments: 3 } });

  // Placeholder 1x1 PNG for seeded KYC scans (no real identity documents are used).
  const uploadDir = process.env.UPLOAD_DIR ?? '/app/uploads';
  fs.mkdirSync(uploadDir, { recursive: true });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const kyc: Array<[string, KycDocType, string, 'APPROVED' | 'PENDING']> = [
    ['ayesha', 'CNIC_FRONT', '35202-2345678-2', 'APPROVED'],
    ['ayesha', 'SELFIE', '35202-2345678-2', 'APPROVED'],
    ['usman', 'CNIC_FRONT', '61101-3456789-5', 'APPROVED'],
    ['ali', 'CNIC_FRONT', '37405-5678901-7', 'PENDING'],
    ['ali', 'CNIC_BACK', '37405-5678901-7', 'PENDING'],
  ];
  for (const [key, docType, cnicNumber, status] of kyc) {
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: users.find((u) => u.key === key)!.email } });
    const storedName = `${key}-${docType.toLowerCase()}.png`;
    fs.writeFileSync(path.join(uploadDir, storedName), png);
    await prisma.kycDocument.create({
      data: { userId: owner.id, docType, cnicNumber, originalName: storedName, storedName, mimeType: 'image/png', sizeBytes: png.length, status, createdAt: daysAgo(11) },
    });
  }

  await prisma.auditLog.create({ data: { action: 'SEED_DATA_LOADED', metadata: { users: users.length, transfers: transfers.length } } });
  console.log(`seed: ${users.length} users, ${transfers.length} transfers, 1 payment link, 1 voucher, ${kyc.length} KYC documents created`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
