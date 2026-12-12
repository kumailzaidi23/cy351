import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api';
import { useAuth } from '../auth';

interface Activity {
  id: number;
  action: string;
  ip: string | null;
  createdAt: string;
}

export function ProfilePage() {
  const { user, reload } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [activity, setActivity] = useState<Activity[]>([]);

  useEffect(() => {
    api<{ activity: Activity[] }>('/me/activity').then((r) => setActivity(r.activity)).catch(() => undefined);
  }, []);

  async function save(e: FormEvent) {
    e.preventDefault();
    setMessage('');
    setError('');
    try {
      // The form only ever sends these two fields.
      await api('/me', { method: 'PATCH', json: { fullName, email } });
      await reload();
      setMessage('Profile updated');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  if (!user) return null;
  return (
    <section className="narrow">
      <h1>Profile</h1>
      <dl>
        <dt>Mobile</dt><dd>{user.phone}</dd>
        <dt>Role</dt><dd>{user.role}</dd>
        <dt>Status</dt><dd>{user.status}</dd>
        <dt>KYC tier</dt><dd>{user.kycTier}</dd>
      </dl>
      <form onSubmit={save}>
        <label>Full name<input value={fullName} onChange={(e) => setFullName(e.target.value)} /></label>
        <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        {message && <p className="ok">{message}</p>}
        {error && <p className="error">{error}</p>}
        <button>Save</button>
      </form>

      <h2>Recent activity</h2>
      <div className="table-scroll"><table>
        <thead><tr><th>When</th><th>Event</th><th>IP</th></tr></thead>
        <tbody>
          {activity.map((a) => (
            <tr key={a.id}><td>{new Date(a.createdAt).toLocaleString('en-PK')}</td><td>{a.action}</td><td>{a.ip}</td></tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}
