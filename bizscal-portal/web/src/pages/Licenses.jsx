import { useState } from 'react';
import { api, formatDate, formatDateTime, isLifetimeDate } from '../lib/api.js';
import { Alert, Badge, CopyKey, Empty, Spinner, UsageBar, useAsync } from '../components/ui.jsx';

export default function Licenses() {
  const { data, loading, error, reload } = useAsync(() => api('/account/licenses'));
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');

  if (loading) return <Spinner />;
  if (error) return <Alert kind="bad">{error}</Alert>;

  const release = async (activationId, domain) => {
    if (!window.confirm(`Release ${domain}? The plugin on that site will stop working until it re-activates.`)) return;
    setBusy(activationId);
    try {
      await api(`/account/activations/${activationId}`, { method: 'DELETE' });
      setNotice(`${domain} released — the seat is free for another site.`);
      await reload();
    } catch (err) {
      setNotice(err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Licenses &amp; sites</h1>
          <p className="page-sub">Each license covers a fixed number of domains. Release one to move it.</p>
        </div>
      </div>

      {notice ? <Alert kind="info">{notice}</Alert> : null}

      {data.licenses.length === 0 ? (
        <div className="card"><Empty>No licenses yet. Start a plan to get one.</Empty></div>
      ) : null}

      {data.licenses.map((license) => {
        const active = license.activations.filter((a) => a.status === 'ACTIVE');
        return (
          <div className="card" key={license.id}>
            <div className="card-head">
              <div>
                <h2>{license.plan?.name || 'License'}</h2>
                <p className="page-sub">
                  Issued {formatDate(license.issuedAt)} ·{' '}
                  {isLifetimeDate(license.expiresAt) ? 'never expires' : `expires ${formatDate(license.expiresAt)}`} ·{' '}
                  {active.length}/{license.maxDomains} sites used
                </p>
              </div>
              <Badge value={license.status} />
            </div>

            <CopyKey value={license.key} />

            <div style={{ marginTop: 14, maxWidth: 340 }}>
              <UsageBar used={license.usage} limit={license.plan?.monthlyLookups ?? 0} />
            </div>

            <h3 style={{ margin: '20px 0 10px' }}>Activated sites</h3>
            {license.activations.length ? (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Domain</th>
                      <th>Status</th>
                      <th>Plugin</th>
                      <th>WordPress</th>
                      <th>Last seen</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {license.activations.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <div>{a.domain}</div>
                          {a.siteUrl ? <div className="small muted">{a.siteUrl}</div> : null}
                        </td>
                        <td><Badge value={a.status} /></td>
                        <td className="muted">{a.pluginVersion || '—'}</td>
                        <td className="muted">{a.wpVersion || '—'}</td>
                        <td className="muted small">{formatDateTime(a.lastSeenAt)}</td>
                        <td>
                          {a.status === 'ACTIVE' ? (
                            <button
                              type="button"
                              className="btn btn-danger btn-sm"
                              disabled={busy === a.id}
                              onClick={() => release(a.id, a.domain)}
                            >
                              {busy === a.id ? 'Releasing…' : 'Release'}
                            </button>
                          ) : (
                            <span className="small muted">released</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <Empty>Nothing activated yet. Enter this key in your WordPress plugin settings.</Empty>
            )}
          </div>
        );
      })}

      <div className="card">
        <h2>How to connect a store</h2>
        <ol className="small muted" style={{ lineHeight: 1.9, paddingLeft: 18, margin: '10px 0 0' }}>
          <li>Install the Bizscal Fraud Prevention plugin on your WordPress site.</li>
          <li>Go to <strong>Fraud Prevention → Settings → License</strong>.</li>
          <li>Paste your license key and press <strong>Activate</strong>.</li>
          <li>The site appears in the table above within a few seconds.</li>
        </ol>
      </div>
    </>
  );
}
