import { useEffect, useState } from 'react';
import { api } from '../../api';
import { QueueRow, type QueueItem } from './QueueRow';

interface KycDoc {
  id: number; docType: string; cnicNumber: string; originalName: string; createdAt: string;
  user: { id: number; fullName: string; phone: string; cnic: string; kycTier: number };
}
interface Account { id: number; fullName: string; phone: string; role: string; status: string; kycTier: number }

const HEAD = <tr><th>ID</th><th>Submitted</th><th>Sender</th><th>Recipient</th><th className="num">Amount</th><th>Memo</th><th /></tr>;

export function CompliancePage() {
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [disputes, setDisputes] = useState<QueueItem[]>([]);
  const [kyc, setKyc] = useState<KycDoc[]>([]);
  const [users, setUsers] = useState<Account[]>([]);
  const [error, setError] = useState('');

  async function load() {
    try {
      const [q, d, k, u] = await Promise.all([
        api<{ queue: QueueItem[] }>('/compliance/queue'),
        api<{ disputes: QueueItem[] }>('/compliance/disputes'),
        api<{ documents: KycDoc[] }>('/compliance/kyc'),
        api<{ users: Account[] }>('/compliance/users'),
      ]);
      setQueue(q.queue); setDisputes(d.disputes); setKyc(k.documents); setUsers(u.users);
    } catch (err) {
      setError((err as Error).message);
    }
  }
  useEffect(() => void load(), []);

  const run = async (path: string, json: unknown) => {
    setError('');
    try { await api(path, { method: 'POST', json }); await load(); } catch (err) { setError((err as Error).message); }
  };
  const withReason = (path: string, extra: object = {}) => {
    const reason = prompt('Reason (recorded in the audit log)');
    if (reason) void run(path, { reason, ...extra });
  };

  return (
    <section>
      <h1>Compliance review</h1>
      {error && <p className="error">{error}</p>}

      <h2>Transfers awaiting review</h2>
      <p className="muted">Transfers above PKR 100,000 are held here after OTP confirmation.</p>
      <div className="table-scroll"><table>
        <thead>{HEAD}</thead>
        <tbody>
          {queue.map((item) => (
            <QueueRow key={item.id} item={item} actions={[
              { label: 'Approve', onClick: () => void run(`/compliance/transfers/${item.id}/approve`, {}) },
              { label: 'Reject', secondary: true, onClick: () => withReason(`/compliance/transfers/${item.id}/reject`) },
            ]} />
          ))}
          {queue.length === 0 && <tr><td colSpan={7} className="muted">Queue is empty.</td></tr>}
        </tbody>
      </table></div>

      <h2>Disputed transfers</h2>
      <div className="table-scroll"><table>
        <thead>{HEAD}</thead>
        <tbody>
          {disputes.map((item) => (
            <QueueRow key={item.id} item={item} actions={[{ label: 'Reverse', onClick: () => withReason(`/compliance/transfers/${item.id}/reverse`) }]} />
          ))}
          {disputes.length === 0 && <tr><td colSpan={7} className="muted">No open disputes.</td></tr>}
        </tbody>
      </table></div>

      <h2>KYC documents</h2>
      <div className="table-scroll"><table>
        <thead><tr><th>Customer</th><th>Document</th><th>CNIC on form</th><th>File</th><th /></tr></thead>
        <tbody>
          {kyc.map((d) => (
            <tr key={d.id}>
              <td>{d.user.fullName}<div className="muted">{d.user.phone} · CNIC {d.user.cnic} · tier {d.user.kycTier}</div></td>
              <td>{d.docType}</td><td>{d.cnicNumber}</td>
              <td><a href={`/api/v1/kyc/documents/${d.id}/file`} target="_blank" rel="noreferrer">{d.originalName}</a></td>
              <td className="actions">
                <button onClick={() => void run(`/compliance/kyc/${d.id}/decision`, { decision: 'APPROVED' })}>Approve</button>
                <button className="secondary" onClick={() => {
                  const reason = prompt('Reason');
                  if (reason) void run(`/compliance/kyc/${d.id}/decision`, { decision: 'REJECTED', reason });
                }}>Reject</button>
              </td>
            </tr>
          ))}
          {kyc.length === 0 && <tr><td colSpan={5} className="muted">Nothing to review.</td></tr>}
        </tbody>
      </table></div>

      <h2>Accounts</h2>
      <div className="table-scroll"><table>
        <thead><tr><th>ID</th><th>Name</th><th>Role</th><th>Status</th><th /></tr></thead>
        <tbody>
          {users.map((u) => (
            <tr key={u.id}>
              <td>{u.id}</td><td>{u.fullName}<div className="muted">{u.phone}</div></td><td>{u.role}</td><td>{u.status}</td>
              <td>
                <button className="secondary" onClick={() => withReason(`/compliance/users/${u.id}/freeze`, { frozen: u.status !== 'FROZEN' })}>
                  {u.status === 'FROZEN' ? 'Unfreeze' : 'Freeze'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}
