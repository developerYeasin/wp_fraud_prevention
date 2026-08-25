import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { Alert, Empty, RatioPill, Spinner, UsageBar, useAsync } from '../components/ui.jsx';

/**
 * Runs the same metered proxy the WordPress plugin uses, so a merchant can
 * check a suspicious number without opening WP admin.
 */
export default function CourierLookup() {
  const dashboard = useAsync(() => api('/account/dashboard'));
  const [phone, setPhone] = useState('');
  const [result, setResult] = useState(null);
  const [usage, setUsage] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (dashboard.loading) return <Spinner />;

  const license = dashboard.data?.licenses?.[0];
  const activation = license?.activations?.find((a) => a.status === 'ACTIVE');
  const plan = dashboard.data?.subscription?.plan;

  const search = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const data = await api('/v1/plugin/courier-check', {
        method: 'POST',
        body: { phone, license_key: license.key, domain: activation.domain },
      });
      setResult(data.result);
      setUsage(data.usage);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (!license) {
    return (
      <>
        <div className="page-head"><h1>Courier lookup</h1></div>
        <div className="card">
          <Empty>
            You need an active license first. <Link to="/plans">Start your free trial</Link>.
          </Empty>
        </div>
      </>
    );
  }

  const couriers = result ? Object.entries(result.couriers) : [];

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Courier lookup</h1>
          <p className="page-sub">
            Check a customer&apos;s delivery history before you ship. Counts against your monthly quota.
          </p>
        </div>
      </div>

      {!activation ? (
        <Alert kind="info">
          Activate the plugin on a site first — lookups are billed against an activated domain.
        </Alert>
      ) : null}

      <div className="card">
        <form onSubmit={search} style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 240px' }}>
            <span className="field-label">Customer phone number</span>
            <input
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01XXXXXXXXX"
              inputMode="tel"
            />
          </div>
          <button className="btn" disabled={busy || !activation}>
            {busy ? 'Checking…' : 'Check'}
          </button>
        </form>

        <div style={{ marginTop: 16, maxWidth: 340 }}>
          <UsageBar
            used={usage ? usage.used : license.usage}
            limit={usage ? usage.limit : (plan?.monthlyLookups ?? 0)}
          />
        </div>
      </div>

      {error ? <Alert kind="bad">{error}</Alert> : null}

      {result ? (
        <>
          <div className="grid grid-4" style={{ marginBottom: 16 }}>
            <div className="stat">
              <div className="stat-label">Success ratio</div>
              <div className="stat-value"><RatioPill rate={result.rate} total={result.total} /></div>
              <div className="stat-note">{result.cached ? 'from 24h cache' : 'fetched live'}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Total parcels</div>
              <div className="stat-value">{result.total}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Delivered</div>
              <div className="stat-value" style={{ color: 'var(--good)' }}>{result.success}</div>
            </div>
            <div className="stat">
              <div className="stat-label">Cancelled</div>
              <div className="stat-value" style={{ color: result.cancelled ? 'var(--bad)' : undefined }}>
                {result.cancelled}
              </div>
            </div>
          </div>

          <div className="card">
            <h2 style={{ marginBottom: 14 }}>Per courier</h2>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Courier</th>
                    <th>Total</th>
                    <th>Delivered</th>
                    <th>Cancelled</th>
                    <th>Ratio</th>
                  </tr>
                </thead>
                <tbody>
                  {couriers.map(([slug, c]) => (
                    <tr key={slug}>
                      <td>
                        {c.logo ? <img className="courier-logo" src={c.logo} alt="" /> : null}
                        {c.name}
                      </td>
                      <td>{c.total}</td>
                      <td>{c.success}</td>
                      <td>{c.cancelled}</td>
                      <td><RatioPill rate={c.rate} total={c.total} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {result.total === 0 ? (
              <Alert kind="info">
                No courier history for this number. First-time buyer — or a number worth verifying by call.
              </Alert>
            ) : null}
          </div>
        </>
      ) : null}
    </>
  );
}
