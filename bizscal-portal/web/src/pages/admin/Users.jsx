import { useState } from 'react';
import { api, formatDate } from '../../lib/api.js';
import { Alert, Badge, Empty, Field, Modal, PasswordInput, Spinner, useAsync } from '../../components/ui.jsx';

export default function AdminUsers() {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(
    () => api(`/admin/users${search ? `?q=${encodeURIComponent(search)}` : ''}`),
    [search],
  );
  const [edit, setEdit] = useState(null);
  const [create, setCreate] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const saveEdit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api(`/admin/users/${edit.id}`, {
        method: 'PATCH',
        body: {
          name: edit.name,
          company: edit.company,
          phone: edit.phone,
          role: edit.role,
          status: edit.status,
          ...(edit.password ? { password: edit.password } : {}),
        },
      });
      setNotice(['good', `${edit.email} updated.`]);
      setEdit(null);
      await reload();
    } catch (err) {
      setNotice(['bad', err.message]);
    } finally {
      setBusy(false);
    }
  };

  const saveCreate = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api('/admin/users', { method: 'POST', body: create });
      setNotice(['good', `${create.email} created.`]);
      setCreate(null);
      await reload();
    } catch (err) {
      setNotice(['bad', err.message]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Clients</h1>
          <p className="page-sub">Every account on the platform.</p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => setCreate({ name: '', email: '', password: '', role: 'CLIENT', company: '', phone: '' })}
        >
          Add client
        </button>
      </div>

      {notice ? <Alert kind={notice[0]}>{notice[1]}</Alert> : null}

      <div className="card">
        <form
          className="card-head"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(query);
          }}
        >
          <div style={{ display: 'flex', gap: 8, flex: '1 1 320px' }}>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, email, company or phone…" />
            <button className="btn btn-ghost btn-sm">Search</button>
          </div>
        </form>

        {loading ? <Spinner /> : error ? <Alert kind="bad">{error}</Alert> : data.users.length === 0 ? (
          <Empty>No accounts match.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Client</th>
                  <th>Subscription</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Joined</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div>{u.name}</div>
                      <div className="small muted">{u.email}</div>
                      {u.company ? <div className="small muted">{u.company}</div> : null}
                    </td>
                    <td>
                      {u.subscription ? (
                        <>
                          <div className="small">{u.subscription.planName}</div>
                          <Badge value={u.subscription.status} />
                          <div className="small muted">until {formatDate(u.subscription.currentPeriodEnd)}</div>
                        </>
                      ) : (
                        <span className="small muted">none</span>
                      )}
                    </td>
                    <td><Badge value={u.role} tone={u.role === 'ADMIN' ? 'warn' : 'mute'} /></td>
                    <td><Badge value={u.status} /></td>
                    <td className="small muted">{formatDate(u.createdAt)}</td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => setEdit({ ...u, password: '' })}
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {edit ? (
        <Modal title="Manage client" subtitle={edit.email} onClose={() => setEdit(null)}>
          <form onSubmit={saveEdit}>
            <Field label="Name">
              <input required value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            </Field>
            <Field label="Company">
              <input value={edit.company || ''} onChange={(e) => setEdit({ ...edit, company: e.target.value })} />
            </Field>
            <Field label="Phone">
              <input value={edit.phone || ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} />
            </Field>
            <Field label="Role">
              <select value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })}>
                <option value="CLIENT">Client</option>
                <option value="ADMIN">Admin</option>
              </select>
            </Field>
            <Field label="Status" hint="Suspending blocks sign-in and every license they own.">
              <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
              </select>
            </Field>
            <Field label="Reset password" hint="Leave blank to keep the current password.">
              <PasswordInput minLength={8} value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} placeholder="New password" />
            </Field>
            <div className="btn-row">
              <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>Cancel</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {create ? (
        <Modal title="Add client" subtitle="They can sign in immediately with this password." onClose={() => setCreate(null)}>
          <form onSubmit={saveCreate}>
            <Field label="Name">
              <input required value={create.name} onChange={(e) => setCreate({ ...create, name: e.target.value })} />
            </Field>
            <Field label="Email">
              <input type="email" required value={create.email} onChange={(e) => setCreate({ ...create, email: e.target.value })} />
            </Field>
            <Field label="Password" hint="At least 8 characters.">
              <PasswordInput required minLength={8} value={create.password} onChange={(e) => setCreate({ ...create, password: e.target.value })} />
            </Field>
            <Field label="Company">
              <input value={create.company} onChange={(e) => setCreate({ ...create, company: e.target.value })} />
            </Field>
            <Field label="Phone">
              <input value={create.phone} onChange={(e) => setCreate({ ...create, phone: e.target.value })} />
            </Field>
            <Field label="Role">
              <select value={create.role} onChange={(e) => setCreate({ ...create, role: e.target.value })}>
                <option value="CLIENT">Client</option>
                <option value="ADMIN">Admin</option>
              </select>
            </Field>
            <div className="btn-row">
              <button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create client'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setCreate(null)}>Cancel</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
