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

/**
 * Statement search for the wallet history screen. Dropped to raw SQL because the ORM could
 * not express the dynamic counterparty join + free-text filter + user-chosen ordering.
 *
 * VULN: V10 — `q`, `sort` and `dir` are concatenated into the statement and executed with
 * $queryRawUnsafe. walletId/limit/offset are numbers computed server-side.
 */
export async function searchStatement(o: SearchOptions): Promise<StatementRow[]> {
  const q = o.q ?? '';
  const sort = o.sort || 'le.created_at';
  const dir = o.dir || 'DESC';
  const offset = (o.page - 1) * o.pageSize;

  const sql = `
    SELECT le.id, le.direction, le.amount::text AS amount, le.balance_after::text AS balance_after,
           le.description, le.created_at, t.id AS transfer_id, t.memo, t.status::text AS status,
           cp.full_name AS counterparty
      FROM ledger_entries le
      LEFT JOIN transfers t ON t.id = le.transfer_id
      LEFT JOIN wallets cw ON cw.id = CASE WHEN t.sender_wallet_id = le.wallet_id
                                           THEN t.recipient_wallet_id ELSE t.sender_wallet_id END
      LEFT JOIN users cp ON cp.id = cw.user_id
     WHERE le.wallet_id = ${o.walletId}
       AND (le.description ILIKE '%${q}%' OR COALESCE(t.memo, '') ILIKE '%${q}%'
            OR COALESCE(cp.full_name, '') ILIKE '%${q}%')
     ORDER BY ${sort} ${dir}
     LIMIT ${o.pageSize} OFFSET ${offset}`;

  return prisma.$queryRawUnsafe<StatementRow[]>(sql);
}
