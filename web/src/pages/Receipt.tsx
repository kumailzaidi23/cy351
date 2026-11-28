import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, pkr } from '../api';
import { useAuth } from '../auth';

interface Party {
  user: { id: number; fullName: string; phone: string };
}

interface Transaction {
  id: number;
  amount: string;
  memo: string | null;
  status: string;
  createdAt: string;
  settledAt: string | null;
  senderWallet: Party;
  recipientWallet: Party;
}

export function ReceiptPage() {
  const { id } = useParams();
  const [tx, setTx] = useState<Transaction>();
  const [error, setError] = useState('');
  const { user } = useAuth();
  const [msg, setMsg] = useState('');

  async function dispute() {
    const reason = prompt('Why are you disputing this transfer? (e.g. sent to the wrong number)');
    if (!reason) return;
    try {
      const r = await api<{ transfer: { status: string } }>(`/transfers/${id}/dispute`, { method: 'POST', json: { reason } });
      setTx((old) => old && { ...old, status: r.transfer.status });
      setMsg('Dispute raised. Compliance will review it.');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    api<{ transaction: Transaction }>(`/transactions/${id}`)
      .then((r) => setTx(r.transaction))
      .catch((err: Error) => setError(err.message));
  }, [id]);

  if (error) return <p className="error">{error}</p>;
  if (!tx) return <p>Loading…</p>;

  return (
    <section className="narrow receipt">
      <h1>Receipt #{tx.id}</h1>
      <dl>
        <dt>Status</dt><dd>{tx.status}</dd>
        <dt>Amount</dt><dd>{pkr(tx.amount)}</dd>
        <dt>From</dt><dd>{tx.senderWallet.user.fullName} ({tx.senderWallet.user.phone})</dd>
        <dt>To</dt><dd>{tx.recipientWallet.user.fullName} ({tx.recipientWallet.user.phone})</dd>
        <dt>Memo</dt><dd>{tx.memo ?? '—'}</dd>
        <dt>Created</dt><dd>{new Date(tx.createdAt).toLocaleString('en-PK')}</dd>
        <dt>Settled</dt><dd>{tx.settledAt ? new Date(tx.settledAt).toLocaleString('en-PK') : '—'}</dd>
      </dl>
      {tx.status === 'SETTLED' && tx.senderWallet.user.id === user?.id && <p><button className="secondary" onClick={() => void dispute()}>Dispute this transfer</button></p>}
      {msg && <p className="ok">{msg}</p>}
      <Link to="/">Back to wallet</Link>
    </section>
  );
}
