import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, formatDate, formatDateTime, isLifetimeDate, money } from '../lib/api.js';
import { Alert, Badge, Empty, Spinner, useAsync } from '../components/ui.jsx';

const RETURN_MESSAGE = {
  success: ['good', 'Payment received — your subscription is active.'],
  failed: ['bad', 'That payment did not go through. Nothing was charged.'],
  cancelled: ['info', 'Payment cancelled. You can try again any time.'],
};

export default function Billing() {
  const [params, setParams] = useSearchParams();
  const payments = useAsync(() => api('/account/payments'));
  const dashboard = useAsync(() => api('/account/dashboard'));
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const returned = params.get('payment');
  useEffect(() => {
    if (!returned) return;
    setNotice(RETURN_MESSAGE[returned] || null);
    // Drop the query param so a refresh does not replay the banner.
    params.delete('payment');
    setParams(params, { replace: true });
  }, [returned]); // eslint-disable-line react-hooks/exhaustive-deps

  if (payments.loading || dashboard.loading) return <Spinner />;
  if (payments.error) return <Alert kind="bad">{payments.error}</Alert>;

  const subscription = dashboard.data?.subscription;

  const cancel = async () => {
    if (!window.confirm('Cancel auto-renewal? Your license keeps working until the period ends.')) return;
    setBusy(true);
    try {
      await api('/account/subscription/cancel', { method: 'POST' });
      setNotice(['info', 'Auto-renewal cancelled. Your license stays active until the end of the period.']);
      await dashboard.reload();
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
          <h1>Billing</h1>
          <p className="page-sub">Your subscription and every payment you have made.</p>
        </div>
        <Link className="btn" to="/plans">Renew or upgrade</Link>
      </div>

      {notice ? <Alert kind={notice[0]}>{notice[1]}</Alert> : null}

      <div className="card">
        <div className="card-head">
          <h2>Current subscription</h2>
          {subscription ? <Badge value={subscription.status} /> : null}
        </div>
        {subscription ? (
          <>
            <div className="grid grid-3">
              <div>
                <div className="stat-label">Plan</div>
                <div style={{ fontSize: 18, fontWeight: 600, marginTop: 4 }}>{subscription.plan.name}</div>
              </div>
              <div>
                <div className="stat-label">Started</div>
                <div style={{ fontSize: 18, fontWeight: 600, marginTop: 4 }}>{formatDate(subscription.startedAt)}</div>
              </div>
              <div>
                <div className="stat-label">Runs until</div>
                <div style={{ fontSize: 18, fontWeight: 600, marginTop: 4 }}>
                  {isLifetimeDate(subscription.currentPeriodEnd) ? 'Never expires' : formatDate(subscription.currentPeriodEnd)}
                </div>
              </div>
            </div>
            {['ACTIVE', 'TRIALING', 'PAST_DUE'].includes(subscription.status) ? (
              <div className="btn-row" style={{ marginTop: 18 }}>
                <button className="btn btn-danger btn-sm" disabled={busy} onClick={cancel}>
                  {busy ? 'Cancelling…' : 'Cancel auto-renewal'}
                </button>
              </div>
            ) : null}
          </>
        ) : (
          <Empty>No subscription yet. <Link to="/plans">Pick a plan</Link> to get started.</Empty>
        )}
      </div>

      <div className="card">
        <h2 style={{ marginBottom: 14 }}>Payment history</h2>
        {payments.data.payments.length ? (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Plan</th>
                  <th>Method</th>
                  <th>Reference</th>
                  <th>Amount</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {payments.data.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="muted small">{formatDateTime(p.createdAt)}</td>
                    <td>{p.planName || '—'}</td>
                    <td className="muted small">{p.provider.replace(/_/g, ' ').toLowerCase()}</td>
                    <td className="muted small">{p.reference || '—'}</td>
                    <td>{money(p.amount, p.currency)}</td>
                    <td>
                      <Badge value={p.status} />
                      {p.reviewNote ? <div className="small muted" style={{ marginTop: 3 }}>{p.reviewNote}</div> : null}
                    </td>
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
