import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { api, pkr } from '../../api';
import { useAuth } from '../../auth';

interface LinkInfo {
  code: string;
  amount: string;
  description: string;
  merchant: { businessName: string; websiteUrl: string | null };
}

/** Returns the URL only when it is http(s) and on the merchant's registered origin. */
function safeReturnUrl(raw: string | null, merchantSite: string | null): string | null {
  if (!raw || !merchantSite) return null;
  try {
    const url = new URL(raw);
    const allowed = new URL(merchantSite).origin;
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === allowed ? url.href : null;
  } catch {
    return null;
  }
}

/** Hosted checkout page opened from a merchant's payment link: /pay/:code?return=<url> */
export function PayPage() {
  const { code } = useParams();
  const [params] = useSearchParams();
  const { user, loading } = useAuth();
  const [link, setLink] = useState<LinkInfo>();
  const [voucher, setVoucher] = useState('');
  const [done, setDone] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ link: LinkInfo }>(`/checkout/${code}`).then((r) => setLink(r.link)).catch((e: Error) => setError(e.message));
  }, [code]);

  async function pay() {
    setError('');
    try {
      const r = await api<{ cashback: string | null }>(`/checkout/${code}/pay`, { method: 'POST', json: { voucherCode: voucher || undefined } });
      setDone(r.cashback ? `Paid. Cashback ${pkr(r.cashback)} added to your wallet.` : 'Paid.');
      // Fix for V12: follow ?return= only if it parses as an http(s) URL on the merchant's
      // registered website origin. javascript:, data: and foreign sites are ignored.
      const target = safeReturnUrl(params.get('return'), link?.merchant.websiteUrl ?? null);
      if (target) {
        setTimeout(() => {
          window.location.assign(target);
        }, 1200);
      }
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (error && !link) return <p className="error">{error}</p>;
  if (!link || loading) return <p className="center">Loading…</p>;

  return (
    <div className="auth-card">
      <h1>{link.merchant.businessName}</h1>
      <p>{link.description}</p>
      <p className="balance">{pkr(link.amount)}</p>
      {!user ? (
        <p>
          <Link to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}>Sign in to pay</Link>
        </p>
      ) : done ? (
        <p className="ok">{done}</p>
      ) : (
        <div className="form">
          <label>Voucher code (optional)<input value={voucher} onChange={(e) => setVoucher(e.target.value.toUpperCase())} /></label>
          <p><button onClick={pay}>Pay from wallet</button></p>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
