import { useEffect, useState, type FormEvent } from 'react';
import { api, pkr } from '../api';

interface MerchantProfile { businessName: string; payoutIban: string | null; websiteUrl: string | null }
interface PayLink { id: number; code: string; amount: string; description: string; _count: { payments: number } }
interface Payment {
  id: number; amount: string; refundedAmount: string; createdAt: string;
  link: { description: string }; refunds: { id: number; amount: string }[];
  transfer: { senderWallet: { user: { fullName: string } } };
}
interface Settlements { pending: { amount: string; iban: string | null }; payouts: { id: number; amount: string; iban: string; createdAt: string }[] }

export function MerchantPage() {
  const [m, setM] = useState<MerchantProfile>();
  const [links, setLinks] = useState<PayLink[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [st, setSt] = useState<Settlements>();
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [iban, setIban] = useState('');
  const [error, setError] = useState('');

  async function load() {
    try {
      const [p, l, pay, s] = await Promise.all([
        api<{ merchant: MerchantProfile }>('/merchant/profile'),
        api<{ links: PayLink[] }>('/merchant/payment-links'),
        api<{ payments: Payment[] }>('/merchant/payments'),
        api<Settlements>('/merchant/settlements'),
      ]);
      setM(p.merchant); setLinks(l.links); setPayments(pay.payments); setSt(s); setIban(p.merchant.payoutIban ?? '');
    } catch (err) {
      setError((err as Error).message);
    }
  }
  useEffect(() => void load(), []);

  const act = (fn: () => Promise<unknown>) => async (e?: FormEvent) => {
    e?.preventDefault();
    setError('');
    try { await fn(); await load(); } catch (err) { setError((err as Error).message); }
  };

  const createLink = act(() => api('/merchant/payment-links', { method: 'POST', json: { amount: Number(amount), description } }));
  const saveIban = act(async () => {
    const currentPassword = prompt('Confirm with your current password to change the payout account');
    if (currentPassword) await api('/merchant/payout-account', { method: 'PUT', json: { payoutIban: iban, currentPassword } });
  });
  const refund = (p: Payment) => act(async () => {
    const value = prompt(`Refund amount for payment #${p.id} (max ${p.amount})`, p.amount);
    if (value) await api(`/merchant/payments/${p.id}/refunds`, { method: 'POST', json: { amount: Number(value) } });
  })();

  if (!m) return error ? <p className="error">{error}</p> : <p>Loading…</p>;
  return (
    <section>
      <h1>{m.businessName}</h1>
      {error && <p className="error">{error}</p>}

      <h2>Settlement</h2>
      <dl>
        <dt>Next payout</dt><dd>{st && pkr(st.pending.amount)} to {st?.pending.iban ?? 'no IBAN set'}</dd>
        <dt>Website</dt><dd>{m.websiteUrl ?? '—'}</dd>
      </dl>
      <form className="toolbar" onSubmit={saveIban}>
        <input value={iban} onChange={(e) => setIban(e.target.value)} placeholder="PK36SCBL0000001123456702" />
        <button>Save payout IBAN</button>
      </form>
      <div className="table-scroll"><table>
        <thead><tr><th>Paid on</th><th>IBAN</th><th className="num">Amount</th></tr></thead>
        <tbody>
          {st?.payouts.map((p) => <tr key={p.id}><td>{new Date(p.createdAt).toLocaleString('en-PK')}</td><td>{p.iban}</td><td className="num">{pkr(p.amount)}</td></tr>)}
          {st?.payouts.length === 0 && <tr><td colSpan={3} className="muted">No payouts yet.</td></tr>}
        </tbody>
      </table></div>

      <h2>Payment links</h2>
      <form className="toolbar" onSubmit={createLink}>
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What is it for?" required />
        <input className="small" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="PKR" required />
        <button>Create link</button>
      </form>
      <div className="table-scroll"><table>
        <thead><tr><th>Link</th><th>Description</th><th className="num">Amount</th><th>Payments</th></tr></thead>
        <tbody>
          {links.map((l) => (
            <tr key={l.id}>
              <td><a href={`/pay/${l.code}`}>{location.origin}/pay/{l.code}</a></td>
              <td>{l.description}</td><td className="num">{pkr(l.amount)}</td><td>{l._count.payments}</td>
            </tr>
          ))}
        </tbody>
      </table></div>

      <h2>Payments received</h2>
      <div className="table-scroll"><table>
        <thead><tr><th>#</th><th>Customer</th><th>For</th><th className="num">Amount</th><th className="num">Refunded</th><th /></tr></thead>
        <tbody>
          {payments.map((p) => (
            <tr key={p.id}>
              <td>{p.id}</td><td>{p.transfer.senderWallet.user.fullName}</td><td>{p.link.description}</td>
              <td className="num">{pkr(p.amount)}</td><td className="num">{pkr(p.refundedAmount)}</td>
              {/* One refund per payment in the UI; the API does not enforce it (V17). */}
              <td>{p.refunds.length === 0 && <button className="secondary" onClick={() => refund(p)}>Refund</button>}</td>
            </tr>
          ))}
          {payments.length === 0 && <tr><td colSpan={6} className="muted">No payments yet.</td></tr>}
        </tbody>
      </table></div>
    </section>
  );
}