import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

export function LoginPage() {
  const { user, reload } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  // Only same-app paths; "//host" would leave the site.
  const nextRaw = params.get('next') ?? '/';
  const next = nextRaw.startsWith('/') && !nextRaw.startsWith('//') ? nextRaw : '/';
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to={next} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/login', { method: 'POST', json: { identifier, password } });
      await reload();
      navigate(next);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-card">
      <span className="brand">Finora</span>
      <h1>Sign in</h1>
      <p className="muted">Use your mobile number or email.</p>
      <form onSubmit={submit}>
        <label>
          Mobile number or e-mail
          <input autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="03001234567" required />
        </label>
        <label>
          Password
          <input autoComplete="current-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <p className="muted">
        New to Finora? <Link to="/register">Open a wallet</Link> · <Link to="/forgot-password">Forgot password?</Link>
      </p>
    </div>
  );
}
