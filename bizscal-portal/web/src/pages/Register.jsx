import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { Alert, Field, PasswordInput } from '../components/ui.jsx';

export default function Register() {
  const { register, user } = useAuth();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '', company: '', phone: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/dashboard" replace />;

  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await register(form);
      navigate('/plans', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <div className="auth-head">
          <div className="brand">
            <div className="brand-mark">B</div>
            <div>
              <div className="brand-name">Bizscal</div>
              <div className="brand-sub">Fraud Prevention</div>
            </div>
          </div>
          <h1>Create your account</h1>
          <p className="page-sub">Start with a 7-day free trial. No card needed.</p>
        </div>

        <Alert kind="bad">{error}</Alert>

        <form onSubmit={submit}>
          <Field label="Your name">
            <input required value={form.name} onChange={set('name')} placeholder="Rahim Uddin" />
          </Field>
          <Field label="Email">
            <input type="email" required autoComplete="email" value={form.email} onChange={set('email')} placeholder="you@yourstore.com" />
          </Field>
          <Field label="Password" hint="At least 8 characters.">
            <PasswordInput required autoComplete="new-password" minLength={8} value={form.password} onChange={set('password')} placeholder="••••••••" />
          </Field>
          <Field label="Store / company">
            <input value={form.company} onChange={set('company')} placeholder="My Shop BD" />
          </Field>
          <Field label="Phone">
            <input value={form.phone} onChange={set('phone')} placeholder="01XXXXXXXXX" />
          </Field>
          <button className="btn" style={{ width: '100%' }} disabled={busy}>
            {busy ? 'Creating…' : 'Create account'}
          </button>
        </form>

        <div className="auth-foot">
          Already have an account? <Link to="/login">Sign in</Link>
        </div>
      </div>
    </div>
  );
}
