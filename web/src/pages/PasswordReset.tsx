import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setMsg('');
    try {
      const r = await api<{ message: string }>('/auth/forgot-password', { method: 'POST', json: { email } });
      setMsg(`${r.message}. Check your inbox.`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="auth-card">
      <h1>Forgot password</h1>
      <form onSubmit={submit}>
        <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
        <button>Send reset link</button>
      </form>
      {msg && <p className="ok">{msg}</p>}
      {error && <p className="error">{error}</p>}
      <p><Link to="/login">Back to sign in</Link></p>
    </div>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const r = await api<{ message: string }>('/auth/reset-password', { method: 'POST', json: { token: params.get('token') ?? '', password } });
      setMsg(r.message);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="auth-card">
      <h1>Choose a new password</h1>
      <form onSubmit={submit}>
        <label>New password<input type="password" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        <button>Update password</button>
      </form>
      {msg && <p className="ok">{msg} <Link to="/login">Sign in</Link></p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
