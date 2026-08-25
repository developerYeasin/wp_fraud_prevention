import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';
import { Alert, Field, PasswordInput } from '../components/ui.jsx';
import AuthLayout from '../components/AuthLayout.jsx';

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
    <AuthLayout
      title="Create your account"
      subtitle="Three days free. No card required."
      alt={{ to: '/login', label: 'Sign in', prompt: 'Already have an account?' }}
      aside={{
        title: 'What you get',
        points: [
          'Every fraud layer unlocked during the trial',
          'Courier success ratio on your orders list',
          'Meta Purchase events only after you confirm an order',
          'Keep it forever for a single ৳500 payment',
        ],
        note: 'Works with any WooCommerce theme. Uninstall any time.',
      }}
    >
      <Alert kind="bad">{error}</Alert>

      <form onSubmit={submit}>
        <div className="auth-grid">
          <Field label="Your name">
            <input required value={form.name} onChange={set('name')} placeholder="Rahim Uddin" />
          </Field>
          <Field label="Phone">
            <input value={form.phone} onChange={set('phone')} placeholder="01XXXXXXXXX" />
          </Field>
        </div>
        <Field label="Email">
          <input type="email" required autoComplete="email" value={form.email} onChange={set('email')} placeholder="you@yourstore.com" />
        </Field>
        <Field label="Password" hint="At least 8 characters.">
          <PasswordInput required autoComplete="new-password" minLength={8} value={form.password} onChange={set('password')} placeholder="••••••••" />
        </Field>
        <Field label="Store / company">
          <input value={form.company} onChange={set('company')} placeholder="My Shop BD" />
        </Field>
        <button className="btn auth-submit" disabled={busy}>
          {busy ? 'Creating…' : 'Create account'}
        </button>
      </form>
    </AuthLayout>
  );
}
