import { useEffect, useState } from 'react';
import { api } from '../../api';
import { QueueRow, type QueueItem } from './QueueRow';

export function CompliancePage() {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ queue: QueueItem[] }>('/compliance/queue')
      .then((r) => setQueue(r.queue))
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <section>
      <h1>Transfers awaiting review</h1>
      <p className="muted">Transfers above PKR 100,000 are held here after OTP confirmation. Approve / reject arrives in the next release.</p>
      {error && <p className="error">{error}</p>}
      <table>
        <thead>
          <tr><th>ID</th><th>Submitted</th><th>Sender</th><th>Recipient</th><th className="num">Amount</th><th>Memo</th></tr>
        </thead>
        <tbody>
          {queue.map((item) => <QueueRow key={item.id} item={item} />)}
          {queue.length === 0 && <tr><td colSpan={6} className="muted">Queue is empty.</td></tr>}
        </tbody>
      </table>
    </section>
  );
}
