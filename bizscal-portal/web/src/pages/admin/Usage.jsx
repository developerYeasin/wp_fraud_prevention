import { api, formatDateTime } from '../../lib/api.js';
import { Alert, Badge, Empty, Spinner, useAsync } from '../../components/ui.jsx';

export default function AdminUsage() {
  const { data, loading, error } = useAsync(() => api('/admin/usage'));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Usage log</h1>
          <p className="page-sub">
            Every proxied API call, across all clients. Phone numbers are stored hashed, never in the clear.
          </p>
        </div>
      </div>

      <div className="card">
        {loading ? <Spinner /> : error ? <Alert kind="bad">{error}</Alert> : data.usage.length === 0 ? (
          <Empty>No API calls yet.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Client</th>
                  <th>License</th>
                  <th>Endpoint</th>
                  <th>Source</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {data.usage.map((u) => (
                  <tr key={u.id}>
                    <td className="small muted">{formatDateTime(u.createdAt)}</td>
                    <td className="small">{u.user ? u.user.email : '—'}</td>
                    <td className="small" style={{ fontFamily: 'var(--mono)' }}>{u.licenseKey || '—'}</td>
                    <td className="small">{u.endpoint}</td>
                    <td className="small muted">{u.meta?.domain || '—'}</td>
                    <td>
                      <Badge value={u.status === 'ok' ? 'ACTIVE' : 'FAILED'} tone={u.status === 'ok' ? 'good' : 'bad'} />
                      {u.cached ? <span className="badge badge-mute" style={{ marginLeft: 6 }}>cached</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
