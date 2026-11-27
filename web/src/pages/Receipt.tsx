import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, pkr } from '../api';

interface Party {
  user: { fullName: string; phone: string };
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
      <Link to="/">Back to wallet</Link>
    </section>
  );
}
