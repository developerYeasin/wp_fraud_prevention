import { Link } from 'react-router-dom';
import { api, daysUntil, formatDate, isLifetimeDate, money } from '../lib/api.js';
import { Alert, Badge, CopyKey, Empty, Spinner, UsageBar, useAsync } from '../components/ui.jsx';
import { useAuth } from '../lib/auth.jsx';

export default function Dashboard() {
  const { user } = useAuth();
  const { data, loading, error } = useAsync(() => api('/account/dashboard'));

  if (loading) return <Spinner />;
  if (error) return <Alert kind="bad">{error}</Alert>;

  const { subscription, licenses, payments, stats } = data;
  const primary = licenses[0];
  const lifetime = subscription ? isLifetimeDate(subscription.currentPeriodEnd) : false;
  const remaining = subscription && !lifetime ? daysUntil(subscription.currentPeriodEnd) : null;
  const expiringSoon = remaining !== null && remaining <= 7 && remaining >= 0;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Welcome back, {user.name.split(' ')[0]}</h1>
          <p className="page-sub">Your license, usage and billing at a glance.</p>
        </div>
        <Link className="btn" to="/plans">
          {subscription ? 'Change plan' : 'Choose a plan'}
        </Link>
      </div>

      {!subscription ? (
        <Alert kind="info">
          You don&apos;t have a subscription yet. <Link to="/plans">Start your free trial</Link> to get a
          license key.
        </Alert>
      ) : null}

      {expiringSoon ? (
        <Alert kind="bad">
          Your {subscription.status === 'TRIALING' ? 'trial' : 'subscription'} ends in {remaining}{' '}
          {remaining === 1 ? 'day' : 'days'}. <Link to="/plans">Renew now</Link> to keep the plugin working.
        </Alert>
      ) : null}

      <div className="grid grid-4" style={{ marginBottom: 18 }}>
        <div className="stat">
          <div className="stat-label">Plan</div>
          <div className="stat-value" style={{ fontSize: 20 }}>{subscription?.plan.name || 'None'}</div>
          <div className="stat-note">
            {subscription ? <Badge value={subscription.status} /> : 'No active subscription'}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">{lifetime ? 'Licence' : 'Renews / expires'}</div>
          <div className="stat-value" style={{ fontSize: 20 }}>
            {!subscription ? '—' : lifetime ? 'Lifetime' : formatDate(subscription.currentPeriodEnd)}
          </div>
          <div className="stat-note">
            {lifetime ? 'never expires' : remaining !== null ? `${Math.max(0, remaining)} days left` : '—'}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Lookups this month</div>
          <div className="stat-value">{stats.lookupsThisMonth.toLocaleString()}</div>
          <div className="stat-note">
            {subscription?.plan.monthlyLookups
              ? `of ${subscription.plan.monthlyLookups.toLocaleString()}`
              : 'unlimited'}
          </div>
        </div>
        <div className="stat">
          <div className="stat-label">Active sites</div>
          <div className="stat-value">{stats.activeDomains}</div>
          <div className="stat-note">of {subscription?.plan.maxDomains ?? 0} allowed</div>
        </div>
      </div>

      {primary ? (
        <div className="card">
          <div className="card-head">
            <div>
              <h2>Your license key</h2>
              <p className="page-sub">Paste this into the plugin: WooCommerce → Fraud Prevention → License.</p>
            </div>
            <Badge value={primary.status} />
          </div>
          <CopyKey value={primary.key} />
          <div style={{ marginTop: 14, maxWidth: 340 }}>
            <UsageBar used={primary.usage} limit={subscription?.plan.monthlyLookups ?? 0} />
          </div>
          {primary.activations.length ? (
            <div className="table-wrap" style={{ marginTop: 16 }}>
              <table>
                <thead>
                  <tr>
                    <th>Site</th>
                    <th>Status</th>
                    <th>Plugin</th>
                    <th>Last seen</th>
                  </tr>
                </thead>
                <tbody>
                  {primary.activations.map((a) => (
                    <tr key={a.id}>
                      <td>{a.domain}</td>
                      <td><Badge value={a.status} /></td>
                      <td className="muted">{a.pluginVersion || '—'}</td>
                      <td className="muted small">{formatDate(a.lastSeenAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="small muted" style={{ marginTop: 14 }}>
              No site activated yet. Enter the key in your WordPress admin to connect a store.
            </p>
          )}
        </div>
      ) : null}

      <div className="card">
        <div className="card-head">
          <h2>Recent payments</h2>
          <Link className="btn btn-ghost btn-sm" to="/billing">View all</Link>
        </div>
        {payments.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Plan</th>
                  <th>Method</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="muted small">{formatDate(p.createdAt)}</td>
                    <td>{p.planName || '—'}</td>
                    <td className="muted small">{p.provider.replace(/_/g, ' ').toLowerCase()}</td>
                    <td>{money(p.amount, p.currency)}</td>
                    <td><Badge value={p.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty>No payments yet.</Empty>
        )}
      </div>
    </>
  );
}
