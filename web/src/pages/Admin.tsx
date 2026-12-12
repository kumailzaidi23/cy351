import { useEffect, useState } from 'react';
import { api, pkr, type Role } from '../api';

interface AdminUser {
  id: number;
  fullName: string;
  phone: string;
  email: string;
  role: Role;
  status: string;
  kycTier: number;
  dailyLimit: string;
  wallet: { balance: string } | null;
}

interface Log {
  id: number;
  action: string;
  targetType: string | null;
  targetId: string | null;
  ip: string | null;
  createdAt: string;
  actor: { fullName: string; role: string } | null;
}

function UserRow({ u, onSaved }: { u: AdminUser; onSaved: () => void }) {
  const [role, setRole] = useState(u.role);
  const [status, setStatus] = useState(u.status);
  const [kycTier, setKycTier] = useState(u.kycTier);
  const [dailyLimit, setDailyLimit] = useState(u.dailyLimit);
  const [error, setError] = useState('');

  async function save() {
    setError('');
    try {
      await api(`/admin/users/${u.id}`, { method: 'PATCH', json: { role, status, kycTier, dailyLimit: Number(dailyLimit) } });
      onSaved();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <tr>
      <td>{u.id}</td>
      <td>{u.fullName}<div className="muted">{u.phone} · {u.email}</div>{error && <div className="error">{error}</div>}</td>
      <td>
        <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
          {['customer', 'merchant', 'compliance', 'admin'].map((r) => <option key={r}>{r}</option>)}
        </select>
      </td>
      <td>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          {['ACTIVE', 'PENDING_KYC', 'FROZEN'].map((s) => <option key={s}>{s}</option>)}
        </select>
      </td>
      <td>
        <select value={kycTier} onChange={(e) => setKycTier(Number(e.target.value))}>
          {[0, 1, 2].map((t) => <option key={t}>{t}</option>)}
        </select>
      </td>
      <td><input className="small" type="number" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} /></td>
      <td className="num">{u.wallet ? pkr(u.wallet.balance) : '—'}</td>
      <td><button onClick={save}>Save</button></td>
    </tr>
  );
}

export function AdminPage() {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [q, setQ] = useState('');
  const [error, setError] = useState('');

  async function load() {
    setError('');
    try {
      const [u, l] = await Promise.all([
        api<{ users: AdminUser[] }>(`/admin/users${q ? `?q=${encodeURIComponent(q)}` : ''}`),
        api<{ logs: Log[] }>('/admin/audit-logs'),
      ]);
      setUsers(u.users);
      setLogs(l.logs);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  return (
    <section>
      <h1>Admin console</h1>
      {error && <p className="error">{error}</p>}
      <div className="toolbar">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search users" />
        <button onClick={() => void load()}>Search</button>
      </div>
      <div className="table-scroll"><table>
        <thead>
          <tr><th>ID</th><th>User</th><th>Role</th><th>Status</th><th>KYC</th><th>Daily limit</th><th className="num">Balance</th><th /></tr>
        </thead>
        <tbody>
          {users.map((u) => <UserRow key={`${u.id}-${u.role}-${u.status}-${u.kycTier}-${u.dailyLimit}`} u={u} onSaved={() => void load()} />)}
        </tbody>
      </table></div>

      <VoucherPanel />

      <h2>Audit log</h2>
      <div className="table-scroll"><table>
        <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Target</th><th>IP</th></tr></thead>
        <tbody>
          {logs.map((l) => (
            <tr key={l.id}>
              <td>{new Date(l.createdAt).toLocaleString('en-PK')}</td>
              <td>{l.actor ? `${l.actor.fullName} (${l.actor.role})` : 'system'}</td>
              <td>{l.action}</td>
              <td>{l.targetType ? `${l.targetType} #${l.targetId}` : ''}</td>
              <td>{l.ip}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

interface Voucher { id: number; code: string; percent: number; maxCashback: string; firstNPayments: number; active: boolean; _count: { redemptions: number } }

function VoucherPanel() {
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [form, setForm] = useState({ code: '', percent: '10', maxCashback: '300', firstNPayments: '3' });
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const load = () => api<{ vouchers: Voucher[] }>('/admin/vouchers').then((r) => setVouchers(r.vouchers)).catch((e: Error) => setError(e.message));
  useEffect(() => void load(), []);

  const call = async (fn: () => Promise<unknown>) => {
    setError(''); setMsg('');
    try { await fn(); await load(); } catch (err) { setError((err as Error).message); }
  };
  const create = () => call(() => api('/admin/vouchers', { method: 'POST', json: {
    code: form.code, percent: Number(form.percent), maxCashback: Number(form.maxCashback), firstNPayments: Number(form.firstNPayments),
  } }));
  const settle = () => call(async () => {
    const r = await api<{ payouts: unknown[] }>('/admin/settlements/run', { method: 'POST' });
    setMsg(`Settlement run complete: ${r.payouts.length} payout(s).`);
  });

  return (
    <>
      <h2>Merchant settlement</h2>
      <p className="muted">Runs automatically every 24 hours. <button onClick={() => void settle()}>Run now</button></p>
      {msg && <p className="ok">{msg}</p>}
      <h2>Vouchers</h2>
      {error && <p className="error">{error}</p>}
      <div className="toolbar">
        <input placeholder="CODE" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
        <input className="small" title="Cashback %" value={form.percent} onChange={(e) => setForm({ ...form, percent: e.target.value })} />
        <input className="small" title="Max cashback PKR" value={form.maxCashback} onChange={(e) => setForm({ ...form, maxCashback: e.target.value })} />
        <input className="small" title="First N payments" value={form.firstNPayments} onChange={(e) => setForm({ ...form, firstNPayments: e.target.value })} />
        <button onClick={() => void create()}>Create</button>
      </div>
      <div className="table-scroll"><table>
        <thead><tr><th>Code</th><th>Cashback</th><th>Applies to</th><th>Used</th><th /></tr></thead>
        <tbody>
          {vouchers.map((v) => (
            <tr key={v.id}>
              <td>{v.code}</td><td>{v.percent}% up to {pkr(v.maxCashback)}</td><td>first {v.firstNPayments} payments</td><td>{v._count.redemptions}</td>
              <td><button className="secondary" onClick={() => void call(() => api(`/admin/vouchers/${v.id}`, { method: 'PATCH', json: { active: !v.active } }))}>{v.active ? 'Disable' : 'Enable'}</button></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </>
  );
}
