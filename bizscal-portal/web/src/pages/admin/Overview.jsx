import { Link } from 'react-router-dom';
import { api, formatDateTime, money } from '../../lib/api.js';
import { Alert, Badge, Empty, Spinner, useAsync } from '../../components/ui.jsx';

export default function AdminOverview() {
  const { data, loading, error } = useAsync(() => api('/admin/overview'));

  if (loading) return <Spinner />;
  if (error) return <Alert kind="bad">{error}</Alert>;

  const { stats, recentPayments, recentActivations } = data;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Admin overview</h1>
          <p className="page-sub">Platform health across every client.</p>
        </div>
        {stats.pendingPayments > 0 ? (
          <Link className="btn" to="/admin/payments">
            Review {stats.pendingPayments} pending payment{stats.pendingPayments === 1 ? '' : 's'}
          </Link>
        ) : null}
      </div>

      {stats.pendingPayments > 0 ? (
        <Alert kind="info">
          {stats.pendingPayments} manual payment{stats.pendingPayments === 1 ? '' : 's'} waiting for approval —
          licenses are not issued until you approve.
        </Alert>
      ) : null}

      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <div className="stat">
          <div className="stat-label">Clients</div>
          <div className="stat-value">{stats.users}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Paying subscriptions</div>
          <div className="stat-value">{stats.activeSubs}</div>
          <div className="stat-note">{stats.trialSubs} on trial</div>
        </div>
        <div className="stat">
          <div className="stat-label">Active licenses</div>
          <div className="stat-value">{stats.activeLicenses}</div>
        </div>
        <div className="stat">
          <div className="stat-label">Revenue this month</div>
          <div className="stat-value">{money(stats.revenueThisMonthBdt)}</div>
        </div>
      </div>

      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <div className="stat">
          <div className="stat-label">Courier lookups this month</div>
          <div className="stat-value">{stats.lookupsThisMonth.toLocaleString()}</div>
          <div className="stat-note">across all clients</div>
        </div>
        <div className="stat">
          <div className="stat-label">Pending payments</div>
          <div className="stat-value" style={{ color: stats.pendingPayments ? 'var(--warn)' : undefined }}>
            {stats.pendingPayments}
          </div>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <div className="card-head">
            <h2>Latest payments</h2>
            <Link className="btn btn-ghost btn-sm" to="/admin/payments">All</Link>
          </div>
          {recentPayments.length ? (
            <div className="table-wrap">
              <table style={{ minWidth: 420 }}>
                <thead>
                  <tr><th>Client</th><th>Amount</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {recentPayments.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div>{p.user.name}</div>
                        <div className="small muted">{p.planName || '—'} · {p.provider.replace(/_/g, ' ').toLowerCase()}</div>
                      </td>
                      <td>{money(p.amount, p.currency)}</td>
                      <td><Badge value={p.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>Nothing yet.</Empty>}
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Recent site activations</h2>
            <Link className="btn btn-ghost btn-sm" to="/admin/licenses">All</Link>
          </div>
          {recentActivations.length ? (
            <div className="table-wrap">
              <table style={{ minWidth: 420 }}>
                <thead>
                  <tr><th>Domain</th><th>Client</th><th>Last seen</th></tr>
                </thead>
                <tbody>
                  {recentActivations.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <div>{a.domain}</div>
                        <Badge value={a.status} />
                      </td>
                      <td className="small muted">{a.user.email}</td>
                      <td className="small muted">{formatDateTime(a.lastSeenAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <Empty>No sites connected yet.</Empty>}
        </div>
      </div>
    </>
  );
}
