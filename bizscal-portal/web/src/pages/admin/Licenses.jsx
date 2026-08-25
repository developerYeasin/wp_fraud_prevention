import { useState } from 'react';
import { api, formatDate, formatDateTime } from '../../lib/api.js';
import { Alert, Badge, CopyKey, Empty, Field, Modal, Spinner, useAsync } from '../../components/ui.jsx';

export default function AdminLicenses() {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const { data, loading, error, reload } = useAsync(
    () => api(`/admin/licenses${search ? `?q=${encodeURIComponent(search)}` : ''}`),
    [search],
  );
  const [edit, setEdit] = useState(null);
  const [issue, setIssue] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const openIssue = async () => {
    setBusy(true);
    try {
      const [users, plans] = await Promise.all([api('/admin/users'), api('/admin/plans')]);
      setIssue({ userId: '', planId: '', days: '', notes: '', users: users.users, plans: plans.plans });
    } catch (err) {
      setNotice(['bad', err.message]);
    } finally {
      setBusy(false);
    }
  };

  const saveIssue = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api('/admin/licenses', {
        method: 'POST',
        body: {
          userId: issue.userId,
          planId: issue.planId,
          ...(issue.days ? { days: Number(issue.days) } : {}),
          ...(issue.notes ? { notes: issue.notes } : {}),
        },
      });
      setNotice(['good', `License ${result.license.key} issued.`]);
      setIssue(null);
      await reload();
    } catch (err) {
      setNotice(['bad', err.message]);
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    setBusy(true);
    try {
      await api(`/admin/licenses/${edit.id}`, {
        method: 'PATCH',
        body: {
          status: edit.status,
          maxDomains: Number(edit.maxDomains),
          expiresAt: edit.expiresAt ? new Date(edit.expiresAt).toISOString() : null,
          notes: edit.notes || '',
        },
      });
      setNotice(['good', `License ${edit.key} updated.`]);
      setEdit(null);
      await reload();
    } catch (err) {
      setNotice(['bad', err.message]);
    } finally {
      setBusy(false);
    }
  };

  const release = async (activationId, domain) => {
    if (!window.confirm(`Release ${domain}?`)) return;
    try {
      await api(`/admin/activations/${activationId}`, { method: 'DELETE' });
      await reload();
    } catch (err) {
      setNotice(['bad', err.message]);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Licenses</h1>
          <p className="page-sub">Every key on the platform, and the sites using it.</p>
        </div>
        <button type="button" className="btn" disabled={busy} onClick={openIssue}>
          Issue license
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
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search key, client or domain…" />
            <button className="btn btn-ghost btn-sm">Search</button>
          </div>
        </form>

        {loading ? <Spinner /> : error ? <Alert kind="bad">{error}</Alert> : data.licenses.length === 0 ? (
          <Empty>No licenses match.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Key</th>
                  <th>Client</th>
                  <th>Plan</th>
                  <th>Sites</th>
                  <th>Usage</th>
                  <th>Expires</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.licenses.map((l) => {
                  const active = l.activations.filter((a) => a.status === 'ACTIVE');
                  return (
                    <tr key={l.id}>
                      <td><CopyKey value={l.key} /></td>
                      <td>
                        <div>{l.user.name}</div>
                        <div className="small muted">{l.user.email}</div>
                      </td>
                      <td>{l.planName || '—'}</td>
                      <td>
                        <div className="small">{active.length}/{l.maxDomains}</div>
                        {active.map((a) => (
                          <div key={a.id} className="small muted" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            {a.domain}
                            <button type="button" className="key-copy" onClick={() => release(a.id, a.domain)}>
                              release
                            </button>
                          </div>
                        ))}
                      </td>
                      <td className="small">{l.usage.toLocaleString()}</td>
                      <td className="small muted">{formatDate(l.expiresAt)}</td>
                      <td><Badge value={l.status} /></td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setEdit({
                              ...l,
                              expiresAt: l.expiresAt ? new Date(l.expiresAt).toISOString().slice(0, 10) : '',
                              notes: l.notes || '',
                            })
                          }
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {edit ? (
        <Modal title="Edit license" subtitle={edit.key} onClose={() => setEdit(null)}>
          <form onSubmit={saveEdit}>
            <Field label="Status" hint="Revoked and suspended keys stop working immediately.">
              <select value={edit.status} onChange={(e) => setEdit({ ...edit, status: e.target.value })}>
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
                <option value="EXPIRED">Expired</option>
                <option value="REVOKED">Revoked</option>
              </select>
            </Field>
            <Field label="Max domains">
              <input type="number" min={1} max={1000} value={edit.maxDomains} onChange={(e) => setEdit({ ...edit, maxDomains: e.target.value })} />
            </Field>
            <Field label="Expires on" hint="Clear the field for a license that never expires.">
              <input type="date" value={edit.expiresAt} onChange={(e) => setEdit({ ...edit, expiresAt: e.target.value })} />
            </Field>
            <Field label="Internal notes">
              <textarea value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />
            </Field>
            <div className="btn-row">
              <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setEdit(null)}>Cancel</button>
            </div>
          </form>
        </Modal>
      ) : null}

      {issue ? (
        <Modal
          title="Issue a license"
          subtitle="Creates a subscription and key directly — no payment needed."
          onClose={() => setIssue(null)}
        >
          <form onSubmit={saveIssue}>
            <Field label="Client">
              <select required value={issue.userId} onChange={(e) => setIssue({ ...issue, userId: e.target.value })}>
                <option value="">Choose a client…</option>
                {issue.users.map((u) => (
                  <option key={u.id} value={u.id}>{u.name} — {u.email}</option>
                ))}
              </select>
            </Field>
            <Field label="Plan">
              <select required value={issue.planId} onChange={(e) => setIssue({ ...issue, planId: e.target.value })}>
                <option value="">Choose a plan…</option>
                {issue.plans.map((p) => (
                  <option key={p.id} value={p.id}>{p.name} — {p.maxDomains} site(s)</option>
                ))}
              </select>
            </Field>
            <Field label="Length in days" hint="Leave blank to use the plan's own interval.">
              <input type="number" min={1} max={3650} value={issue.days} onChange={(e) => setIssue({ ...issue, days: e.target.value })} placeholder="365" />
            </Field>
            <Field label="Internal notes">
              <textarea value={issue.notes} onChange={(e) => setIssue({ ...issue, notes: e.target.value })} placeholder="Comped for the launch partner programme" />
            </Field>
            <div className="btn-row">
              <button className="btn" disabled={busy}>{busy ? 'Issuing…' : 'Issue license'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setIssue(null)}>Cancel</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
