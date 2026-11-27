import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';

export function RegisterPage() {
  const { reload } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    fullName: '', phone: '', email: '', cnic: '', password: '',
    accountType: 'customer' as 'customer' | 'merchant', businessName: '',
  });
  const [error, setError] = useState('');
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      const { businessName, ...rest } = form;
      await api('/auth/register', {
        method: 'POST',
        json: form.accountType === 'merchant' ? { ...rest, businessName } : rest,
      });
      await reload();
      navigate('/');
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="auth-card">
      <h1>Open a KhaataPay wallet</h1>
      <form onSubmit={submit}>
        <label>Full name<input value={form.fullName} onChange={set('fullName')} required /></label>
        <label>Mobile number<input value={form.phone} onChange={set('phone')} placeholder="03XXXXXXXXX" required /></label>
        <label>E-mail<input type="email" value={form.email} onChange={set('email')} required /></label>
        <label>CNIC<input value={form.cnic} onChange={set('cnic')} placeholder="35202-1234567-1" required /></label>
        <label>Password<input type="password" value={form.password} onChange={set('password')} minLength={8} required /></label>
        <label>
          Account type
          <select value={form.accountType} onChange={set('accountType')}>
            <option value="customer">Personal</option>
            <option value="merchant">Business (merchant)</option>
          </select>
        </label>
        {form.accountType === 'merchant' && (
          <label>Business name<input value={form.businessName} onChange={set('businessName')} required /></label>
        )}
        {error && <p className="error">{error}</p>}
        <button>Create account</button>
      </form>
      <p className="muted">
        Already registered? <Link to="/login">Sign in</Link>
      </p>
    </div>
  );
}
