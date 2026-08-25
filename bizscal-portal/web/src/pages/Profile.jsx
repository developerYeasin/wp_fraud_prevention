import { useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import { Alert, Field, PasswordInput } from '../components/ui.jsx';

export default function Profile() {
  const { user, refresh } = useAuth();
  const [profile, setProfile] = useState({
    name: user.name || '',
    company: user.company || '',
    phone: user.phone || '',
  });
  const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '' });
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState('');

  const saveProfile = async (event) => {
    event.preventDefault();
    setBusy('profile');
    setNotice(null);
    try {
      await api('/auth/me', { method: 'PATCH', body: profile });
      await refresh();
      setNotice(['good', 'Profile saved.']);
    } catch (err) {
      setNotice(['bad', err.message]);
    } finally {
      setBusy('');
    }
  };

  const changePassword = async (event) => {
    event.preventDefault();
    setBusy('password');
    setNotice(null);
    try {
      await api('/auth/change-password', { method: 'POST', body: passwords });
      setPasswords({ currentPassword: '', newPassword: '' });
      setNotice(['good', 'Password changed.']);
    } catch (err) {
      setNotice(['bad', err.message]);
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Profile</h1>
          <p className="page-sub">Your contact details and password.</p>
        </div>
      </div>

      {notice ? <Alert kind={notice[0]}>{notice[1]}</Alert> : null}

      <div className="grid grid-2">
        <div className="card">
          <h2 style={{ marginBottom: 14 }}>Details</h2>
          <form onSubmit={saveProfile}>
            <Field label="Email" hint="Contact support to change your sign-in email.">
              <input value={user.email} disabled />
            </Field>
            <Field label="Name">
              <input required value={profile.name} onChange={(e) => setProfile({ ...profile, name: e.target.value })} />
            </Field>
            <Field label="Store / company">
              <input value={profile.company} onChange={(e) => setProfile({ ...profile, company: e.target.value })} />
            </Field>
            <Field label="Phone">
              <input value={profile.phone} onChange={(e) => setProfile({ ...profile, phone: e.target.value })} placeholder="01XXXXXXXXX" />
            </Field>
            <button className="btn" disabled={busy === 'profile'}>
              {busy === 'profile' ? 'Saving…' : 'Save changes'}
            </button>
          </form>
        </div>

        <div className="card">
          <h2 style={{ marginBottom: 14 }}>Password</h2>
          <form onSubmit={changePassword}>
            <Field label="Current password">
              <PasswordInput
                required
                autoComplete="current-password"
                value={passwords.currentPassword}
                onChange={(e) => setPasswords({ ...passwords, currentPassword: e.target.value })}
              />
            </Field>
            <Field label="New password" hint="At least 8 characters.">
              <PasswordInput
                required
                minLength={8}
                autoComplete="new-password"
                value={passwords.newPassword}
                onChange={(e) => setPasswords({ ...passwords, newPassword: e.target.value })}
              />
            </Field>
            <button className="btn" disabled={busy === 'password'}>
              {busy === 'password' ? 'Updating…' : 'Change password'}
            </button>
          </form>
        </div>
      </div>
    </>
  );
}
