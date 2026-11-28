import { Prisma } from '@prisma/client';
import { prisma } from '../../db';

export interface StatementRow {
  id: number;
  direction: 'DEBIT' | 'CREDIT';
  amount: string;
  balance_after: string;
  description: string;
  created_at: Date;
  transfer_id: number | null;
  memo: string | null;
  status: string | null;
  counterparty: string | null;
}

export interface SearchOptions {
  walletId: number;
  q?: string;
  sort?: string;
  dir?: string;
  page: number;
  pageSize: number;
}

// Identifiers cannot be bound as parameters, so sort column and direction are chosen from fixed
// lists; anything else falls back to the default (fix for V10).
const SORT_COLUMNS = { 'le.created_at': Prisma.sql`le.created_at`, 'le.amount': Prisma.sql`le.amount` } as const;
const DIRECTIONS = { ASC: Prisma.sql`ASC`, DESC: Prisma.sql`DESC` } as const;

/**
 * Statement search for the wallet history screen. Raw SQL because the ORM cannot express the
 * dynamic counterparty join + free-text filter + user-chosen ordering.
 *
 * Fix for V10: tagged $queryRaw binds every value as a parameter (including the LIKE pattern,
 * with % and _ escaped), and ORDER BY uses only allow-listed SQL fragments.
 */
export async function searchStatement(o: SearchOptions): Promise<StatementRow[]> {
  const pattern = `%${(o.q ?? '').replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const sort = SORT_COLUMNS[o.sort as keyof typeof SORT_COLUMNS] ?? SORT_COLUMNS['le.created_at'];
  const dir = DIRECTIONS[(o.dir ?? '').toUpperCase() as keyof typeof DIRECTIONS] ?? DIRECTIONS.DESC;
  const offset = (o.page - 1) * o.pageSize;

  return prisma.$queryRaw<StatementRow[]>`
    SELECT le.id, le.direction, le.amount::text AS amount, le.balance_after::text AS balance_after,
           le.description, le.created_at, t.id AS transfer_id, t.memo, t.status::text AS status,
           cp.full_name AS counterparty
      FROM ledger_entries le
      LEFT JOIN transfers t ON t.id = le.transfer_id
      LEFT JOIN wallets cw ON cw.id = CASE WHEN t.sender_wallet_id = le.wallet_id
                                           THEN t.recipient_wallet_id ELSE t.sender_wallet_id END
      LEFT JOIN users cp ON cp.id = cw.user_id
     WHERE le.wallet_id = ${o.walletId}
       AND (le.description ILIKE ${pattern} OR COALESCE(t.memo, '') ILIKE ${pattern}
            OR COALESCE(cp.full_name, '') ILIKE ${pattern})
     ORDER BY ${sort} ${dir}, le.id DESC
     LIMIT ${o.pageSize} OFFSET ${offset}`;
}
