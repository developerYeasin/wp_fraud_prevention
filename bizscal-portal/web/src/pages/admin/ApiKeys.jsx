import { useState } from 'react';
import { api, formatDateTime } from '../../lib/api.js';
import { Alert, Badge, Empty, Field, Modal, PasswordInput, RatioPill, Spinner, useAsync } from '../../components/ui.jsx';

/**
 * Platform credentials. Secrets are write-only — the server stores AES-GCM
 * ciphertext and only ever returns a hint like "bdc_…xepv".
 */
export default function AdminApiKeys() {
  const { data, loading, error, reload } = useAsync(() => api('/admin/api-keys'));
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [testPhone, setTestPhone] = useState('01834886669');
  const [testResult, setTestResult] = useState(null);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      if (form.id) {
        await api(`/admin/api-keys/${form.id}`, {
          method: 'PATCH',
          body: { label: form.label, ...(form.secret ? { secret: form.secret } : {}), isActive: form.isActive },
        });
      } else {
        await api('/admin/api-keys', {
          method: 'POST',
          body: { provider: form.provider, label: form.label, secret: form.secret, isActive: form.isActive },
        });
      }
      setForm(null);
      setNotice(['good', 'API key saved.']);
      await reload();
    } catch (err) {
      setNotice(['bad', err.message]);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (key) => {
    if (!window.confirm(`Delete "${key.label}"? Client lookups will fail if this was the live key.`)) return;
    try {
      await api(`/admin/api-keys/${key.id}`, { method: 'DELETE' });
      setNotice(['good', 'Key deleted.']);
      await reload();
    } catch (err) {
      setNotice(['bad', err.message]);
    }
  };

  const toggle = async (key) => {
    try {
      await api(`/admin/api-keys/${key.id}`, { method: 'PATCH', body: { isActive: !key.isActive } });
      await reload();
    } catch (err) {
      setNotice(['bad', err.message]);
    }
  };

  const runTest = async () => {
    setBusy(true);
    setTestResult(null);
    setNotice(null);
    try {
      const result = await api('/admin/api-keys/test', { method: 'POST', body: { phone: testPhone } });
      setTestResult(result.result);
      setNotice(['good', 'The live key works — bdcourier answered.']);
    } catch (err) {
      setNotice(['bad', `Test failed: ${err.message}`]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>API keys</h1>
          <p className="page-sub">
            The bdcourier key lives here, not on client sites — every lookup is proxied through this server.
          </p>
        </div>
        <button
          type="button"
          className="btn"
          onClick={() => setForm({ provider: 'BDCOURIER', label: '', secret: '', isActive: true })}
        >
          Add key
        </button>
      </div>

      {notice ? <Alert kind={notice[0]}>{notice[1]}</Alert> : null}

      <div className="card">
        {loading ? <Spinner /> : error ? <Alert kind="bad">{error}</Alert> : data.keys.length === 0 ? (
          <Empty>No API key stored. Client courier lookups will fail until you add one.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Provider</th>
                  <th>Label</th>
                  <th>Key</th>
                  <th>State</th>
                  <th>Last used</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.keys.map((k) => (
                  <tr key={k.id}>
                    <td>{k.provider}</td>
                    <td>{k.label}</td>
                    <td style={{ fontFamily: 'var(--mono)' }} className="small">{k.hint}</td>
                    <td><Badge value={k.isActive ? 'ACTIVE' : 'DEACTIVATED'} /></td>
                    <td className="small muted">{k.lastUsedAt ? formatDateTime(k.lastUsedAt) : 'never'}</td>
                    <td>
                      <div className="btn-row">
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => toggle(k)}>
                          {k.isActive ? 'Disable' : 'Make live'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setForm({ id: k.id, provider: k.provider, label: k.label, secret: '', isActive: k.isActive })}
                        >
                          Edit
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(k)}>
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2 style={{ marginBottom: 6 }}>Test the live key</h2>
        <p className="page-sub" style={{ marginBottom: 14 }}>
          Runs a real bdcourier lookup, bypassing the cache. Does not count against any client&apos;s quota.
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 220px' }}>
            <span className="field-label">Phone number</span>
            <input value={testPhone} onChange={(e) => setTestPhone(e.target.value)} placeholder="01XXXXXXXXX" />
          </div>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={runTest}>
            {busy ? 'Testing…' : 'Run test'}
          </button>
        </div>

        {testResult ? (
          <div className="grid grid-4" style={{ marginTop: 16 }}>
            <div className="stat">
              <div className="stat-label">Ratio</div>
              <div className="stat-value"><RatioPill rate={testResult.rate} total={testResult.total} /></div>
            </div>
            <div className="stat">
              <div className="stat-label">Total</div>
              <div className="stat-value">{testResult.total}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Delivered</div>
              <div className="stat-value">{testResult.success}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Cancelled</div>
              <div className="stat-value">{testResult.cancelled}</div>
            </div>
          </div>
        ) : null}
      </div>

      {form ? (
        <Modal
          title={form.id ? 'Edit API key' : 'Add API key'}
          subtitle="Secrets are encrypted at rest and never sent back to the browser."
          onClose={() => setForm(null)}
        >
          <form onSubmit={save}>
            <Field label="Provider">
              <select value={form.provider} disabled={Boolean(form.id)} onChange={(e) => setForm({ ...form, provider: e.target.value })}>
                <option value="BDCOURIER">BDCOURIER — courier history lookups</option>
              </select>
            </Field>
            <Field label="Label" hint="Just for you, e.g. which account it belongs to.">
              <input required value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} placeholder="bdcourier.com — main account" />
            </Field>
            <Field
              label={form.id ? 'New secret (leave blank to keep the current one)' : 'Secret'}
              hint="Paste the bearer token from your bdcourier dashboard."
            >
              <PasswordInput
                required={!form.id}
                value={form.secret}
                onChange={(e) => setForm({ ...form, secret: e.target.value })}
                placeholder="bdc_..."
              />
            </Field>
            <label className="field" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="checkbox"
                style={{ width: 'auto' }}
                checked={form.isActive}
                onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
              />
              <span className="small">Make this the live key (disables any other key for this provider)</span>
            </label>
            <div className="btn-row">
              <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save key'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Cancel</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
