import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, pkr } from '../api';
import { useAuth } from '../auth';

interface Row {
  id: number;
  direction: 'DEBIT' | 'CREDIT';
  amount: string;
  balance_after: string;
  description: string;
  created_at: string;
  transfer_id: number | null;
  memo: string | null;
  counterparty: string | null;
}

export function DashboardPage() {
  const { user } = useAuth();
  const [balance, setBalance] = useState<string>();
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState('');
  const [sort, setSort] = useState('le.created_at');
  const [dir, setDir] = useState('DESC');
  const [page, setPage] = useState(1);
  const [error, setError] = useState('');

  async function load(p = page) {
    setError('');
    try {
      const params = new URLSearchParams({ q, sort, dir, page: String(p) });
      const [w, t] = await Promise.all([
        api<{ wallet: { balance: string } }>('/wallets/me'),
        api<{ transactions: Row[] }>(`/transactions?${params}`),
      ]);
      setBalance(w.wallet.balance);
      setRows(t.transactions);
      setPage(p);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    void load(1);
    // Re-query when the sort controls change; the search box submits explicitly.
  }, [sort, dir]);

  function search(e: FormEvent) {
    e.preventDefault();
    void load(1);
  }

  return (
    <section>
      <h1>Wallet</h1>
      <div className="balance-card">
        <div>
          <div className="muted">Available balance</div>
          <div className="balance">{balance === undefined ? '—' : pkr(balance)}</div>
        </div>
        <div className="muted right">
          KYC tier {user?.kycTier} · daily limit {user && pkr(user.dailyLimit)}
          <br />
          <Link to="/send" className="button">Send money</Link>
        </div>
      </div>

      <h2 className="statement-title">Statement <a className="muted" href="/api/v1/transactions/export.csv">Download CSV (90 days)</a></h2>
      <form className="toolbar" onSubmit={search}>
        <input aria-label="Search statement" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, memo or description" />
        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="le.created_at">Date</option>
          <option value="le.amount">Amount</option>
        </select>
        <select aria-label="Sort order" value={dir} onChange={(e) => setDir(e.target.value)}>
          <option value="DESC">Newest / largest first</option>
          <option value="ASC">Oldest / smallest first</option>
        </select>
        <button>Search</button>
      </form>
      {error && <p className="error">{error}</p>}

      <div className="table-scroll"><table>
        <thead>
          <tr><th>Date</th><th>Description</th><th>Memo</th><th className="num">Amount</th><th className="num">Balance</th><th /></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{new Date(r.created_at).toLocaleString('en-PK')}</td>
              <td>{r.description}</td>
              <td>{r.memo}</td>
              <td className={`num ${r.direction === 'DEBIT' ? 'debit' : 'credit'}`}>
                {r.direction === 'DEBIT' ? '−' : '+'}{pkr(r.amount)}
              </td>
              <td className="num">{pkr(r.balance_after)}</td>
              <td>{r.transfer_id && <Link to={`/transactions/${r.transfer_id}`}>Receipt</Link>}</td>
            </tr>
          ))}
          {rows.length === 0 && <tr><td colSpan={6} className="muted">No transactions.</td></tr>}
        </tbody>
      </table></div>
      <div className="pager">
        <button disabled={page <= 1} onClick={() => void load(page - 1)}>Previous</button>
        <span>Page {page}</span>
        <button disabled={rows.length < 20} onClick={() => void load(page + 1)}>Next</button>
      </div>
    </section>
  );
}
