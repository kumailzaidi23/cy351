import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api, pkr } from '../api';
import { useAuth } from '../auth';

interface Transfer {
  id: number;
  amount: string;
  status: string;
}

type Step = 'details' | 'otp' | 'done';

export function SendPage() {
  const { reload } = useAuth();
  const [step, setStep] = useState<Step>('details');
  const [phone, setPhone] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSentTo, setOtpSentTo] = useState('');
  const [transfer, setTransfer] = useState<Transfer>();
  const [error, setError] = useState('');

  async function lookup() {
    setError('');
    setRecipientName('');
    try {
      const { user } = await api<{ user: { fullName: string } }>(`/users/lookup?phone=${encodeURIComponent(phone)}`);
      setRecipientName(user.fullName);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function initiate(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await api<{ transfer: Transfer; otpSentTo: string }>('/transfers', {
        method: 'POST',
        json: { recipientPhone: phone, amount: Number(amount), memo: memo || undefined },
      });
      setTransfer(res.transfer);
      setOtpSentTo(res.otpSentTo);
      setStep('otp');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const res = await api<{ transfer: Transfer }>(`/transfers/${transfer!.id}/confirm`, { method: 'POST', json: { otp } });
      setTransfer(res.transfer);
      setStep('done');
      await reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function cancel() {
    await api(`/transfers/${transfer!.id}/cancel`, { method: 'POST' }).catch(() => undefined);
    setStep('details');
    setTransfer(undefined);
    setOtp('');
  }

  return (
    <section className="narrow">
      <h1>Send money</h1>
      {step === 'details' && (
        <form onSubmit={initiate}>
          <label>
            Recipient mobile number
            <div className="row">
              <input
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setRecipientName('');
                }}
                placeholder="03XXXXXXXXX"
                required
              />
              <button type="button" onClick={lookup}>Check</button>
            </div>
          </label>
          {recipientName && <p className="ok">Sending to <strong>{recipientName}</strong></p>}
          <label>Amount (PKR)<input type="number" min="1" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
          <label>Memo (optional)<input value={memo} maxLength={280} onChange={(e) => setMemo(e.target.value)} /></label>
          <p className="muted">Transfers above PKR 100,000 are reviewed by Compliance before settlement.</p>
          {error && <p className="error">{error}</p>}
          <button disabled={!recipientName}>Continue</button>
        </form>
      )}

      {step === 'otp' && transfer && (
        <form onSubmit={confirm}>
          <p>
            Enter the 4-digit code sent to <strong>{otpSentTo}</strong> to send {pkr(transfer.amount)} to {recipientName}.
          </p>
          <label>One-time code<input value={otp} onChange={(e) => setOtp(e.target.value)} inputMode="numeric" maxLength={4} required /></label>
          {error && <p className="error">{error}</p>}
          <div className="row">
            <button>Confirm transfer</button>
            <button type="button" className="secondary" onClick={cancel}>Cancel</button>
          </div>
        </form>
      )}

      {step === 'done' && transfer && (
        <div>
          <p className="ok">
            {transfer.status === 'SETTLED'
              ? `Sent ${pkr(transfer.amount)} to ${recipientName}.`
              : `Transfer #${transfer.id} is ${transfer.status.replace('_', ' ').toLowerCase()}; Compliance will review it.`}
          </p>
          <Link to={`/transactions/${transfer.id}`}>View receipt</Link> · <Link to="/">Back to wallet</Link>
        </div>
      )}
    </section>
  );
}
