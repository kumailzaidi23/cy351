import { useEffect, useState } from 'react';
import { api } from '../api';

interface MerchantProfile {
  businessName: string;
  payoutIban: string | null;
  websiteUrl: string | null;
}

export function MerchantPage() {
  const [m, setM] = useState<MerchantProfile>();
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ merchant: MerchantProfile }>('/merchant/profile')
      .then((r) => setM(r.merchant))
      .catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <p className="error">{error}</p>;
  if (!m) return <p>Loading…</p>;
  return (
    <section className="narrow">
      <h1>{m.businessName}</h1>
      <dl>
        <dt>Payout IBAN</dt><dd>{m.payoutIban ?? 'Not set'}</dd>
        <dt>Website</dt><dd>{m.websiteUrl ?? '—'}</dd>
      </dl>
      <p className="muted">Payment links, refunds and settlements are coming in the next release.</p>
    </section>
  );
}
