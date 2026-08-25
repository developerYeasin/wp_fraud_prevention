import { useState } from 'react';
import { api, formatDateTime, money } from '../../lib/api.js';
import { Alert, Badge, Empty, Field, Modal, Spinner, useAsync } from '../../components/ui.jsx';

const FILTERS = ['PENDING', 'PAID', 'REJECTED', 'FAILED', ''];

export default function AdminPayments() {
  const [filter, setFilter] = useState('PENDING');
  const { data, loading, error, reload } = useAsync(
    () => api(`/admin/payments${filter ? `?status=${filter}` : ''}`),
    [filter],
  );
  const [review, setReview] = useState(null);
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const act = async (decision) => {
    setBusy(true);
    try {
      const result = await api(`/admin/payments/${review.id}/${decision}`, {
        method: 'POST',
        body: { note },
      });
      setNotice([
        'good',
        decision === 'approve'
          ? `Approved. License ${result.license?.key || ''} is now active for ${review.user.email}.`
          : `Payment from ${review.user.email} rejected.`,
      ]);
      setReview(null);
      setNote('');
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
          <h1>Payments</h1>
          <p className="page-sub">
            Approving a manual payment is what issues or renews the client&apos;s license.
          </p>
        </div>
      </div>

      {notice ? <Alert kind={notice[0]}>{notice[1]}</Alert> : null}

      <div className="card">
        <div className="card-head">
          <div className="btn-row">
            {FILTERS.map((f) => (
              <button
                key={f || 'all'}
                type="button"
                className={`btn btn-sm ${filter === f ? '' : 'btn-ghost'}`}
                onClick={() => setFilter(f)}
              >
                {f ? f.toLowerCase() : 'all'}
              </button>
            ))}
          </div>
        </div>

        {loading ? <Spinner /> : error ? <Alert kind="bad">{error}</Alert> : data.payments.length === 0 ? (
          <Empty>Nothing here.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Submitted</th>
                  <th>Client</th>
                  <th>Plan</th>
                  <th>Method</th>
                  <th>TrxID</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="small muted">{formatDateTime(p.createdAt)}</td>
                    <td>
                      <div>{p.user.name}</div>
                      <div className="small muted">{p.user.email}</div>
                    </td>
                    <td>{p.planName || '—'}</td>
                    <td className="small muted">{p.provider.replace(/_/g, ' ').toLowerCase()}</td>
                    <td>
                      <div className="small" style={{ fontFamily: 'var(--mono)' }}>{p.reference || '—'}</div>
                      {p.senderNumber ? <div className="small muted">from {p.senderNumber}</div> : null}
                    </td>
                    <td>{money(p.amount, p.currency)}</td>
                    <td><Badge value={p.status} /></td>
                    <td>
                      {p.status === 'PENDING' ? (
                        <button type="button" className="btn btn-sm" onClick={() => setReview(p)}>
                          Review
                        </button>
                      ) : p.reviewNote ? (
                        <span className="small muted">{p.reviewNote}</span>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {review ? (
        <Modal
          title="Review payment"
          subtitle={`${review.user.name} · ${money(review.amount, review.currency)}`}
          onClose={() => setReview(null)}
        >
          <div className="card" style={{ background: 'var(--bg)', marginBottom: 14 }}>
            <div className="small muted">Method</div>
            <div style={{ marginBottom: 8 }}>{review.provider.replace(/_/g, ' ').toLowerCase()}</div>
            <div className="small muted">Transaction ID</div>
            <div style={{ fontFamily: 'var(--mono)', marginBottom: 8 }}>{review.reference || '—'}</div>
            <div className="small muted">Sent from</div>
            <div style={{ marginBottom: 8 }}>{review.senderNumber || '—'}</div>
            <div className="small muted">Plan</div>
            <div>{review.planName || '—'}</div>
          </div>

          <Alert kind="info">
            Check this TrxID against your bKash/Nagad statement before approving. Approving extends the
            subscription and activates the license immediately.
          </Alert>

          <Field label="Note (optional)" hint="Stored on the payment and shown to the client.">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Verified against statement" />
          </Field>

          <div className="btn-row">
            <button type="button" className="btn btn-good" disabled={busy} onClick={() => act('approve')}>
              {busy ? 'Working…' : 'Approve & issue license'}
            </button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => act('reject')}>
              Reject
            </button>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
