import { useState } from 'react';
import { api, money } from '../../lib/api.js';
import { Alert, Badge, Empty, Field, Modal, Spinner, useAsync } from '../../components/ui.jsx';

const BLANK = {
  slug: '',
  name: '',
  description: '',
  priceBdt: 0,
  priceUsd: 0,
  intervalDays: 365,
  trialDays: 7,
  maxDomains: 1,
  monthlyLookups: 1000,
  features: '',
  isActive: true,
  sortOrder: 0,
};

export default function AdminPlans() {
  const { data, loading, error, reload } = useAsync(() => api('/admin/plans'));
  const [form, setForm] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    const body = {
      slug: form.slug,
      name: form.name,
      description: form.description,
      priceBdt: Number(form.priceBdt),
      priceUsd: Number(form.priceUsd),
      intervalDays: Number(form.intervalDays),
      trialDays: Number(form.trialDays),
      maxDomains: Number(form.maxDomains),
      monthlyLookups: Number(form.monthlyLookups),
      // One feature per line in the textarea.
      features: form.features.split('\n').map((f) => f.trim()).filter(Boolean),
      isActive: form.isActive,
      sortOrder: Number(form.sortOrder),
    };
    try {
      if (form.id) await api(`/admin/plans/${form.id}`, { method: 'PATCH', body });
      else await api('/admin/plans', { method: 'POST', body });
      setNotice(['good', `Plan "${form.name}" saved.`]);
      setForm(null);
      await reload();
    } catch (err) {
      setNotice(['bad', err.message]);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (plan) => {
    if (!window.confirm(`Delete "${plan.name}"? Plans with subscribers are retired instead of deleted.`)) return;
    try {
      const result = await api(`/admin/plans/${plan.id}`, { method: 'DELETE' });
      setNotice(['good', result.retired ? `"${plan.name}" retired — existing subscribers keep it.` : 'Plan deleted.']);
      await reload();
    } catch (err) {
      setNotice(['bad', err.message]);
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Plans</h1>
          <p className="page-sub">What clients can buy, and what each tier unlocks.</p>
        </div>
        <button type="button" className="btn" onClick={() => setForm({ ...BLANK })}>Add plan</button>
      </div>

      {notice ? <Alert kind={notice[0]}>{notice[1]}</Alert> : null}

      <div className="card">
        {loading ? <Spinner /> : error ? <Alert kind="bad">{error}</Alert> : data.plans.length === 0 ? (
          <Empty>No plans yet.</Empty>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Plan</th>
                  <th>Price</th>
                  <th>Period</th>
                  <th>Sites</th>
                  <th>Lookups / mo</th>
                  <th>Subscribers</th>
                  <th>State</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {data.plans.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <div>{p.name}</div>
                      <div className="small muted">{p.slug}</div>
                    </td>
                    <td>
                      <div>{p.priceBdt ? money(p.priceBdt) : 'Free'}</div>
                      {p.priceUsd ? <div className="small muted">{money(p.priceUsd, 'USD')}</div> : null}
                    </td>
                    <td className="small">{p.intervalDays}d {p.trialDays ? <span className="muted">+ {p.trialDays}d trial</span> : null}</td>
                    <td>{p.maxDomains}</td>
                    <td>{p.monthlyLookups ? p.monthlyLookups.toLocaleString() : 'unlimited'}</td>
                    <td>{p.subscribers}</td>
                    <td><Badge value={p.isActive ? 'ACTIVE' : 'DEACTIVATED'} /></td>
                    <td>
                      <div className="btn-row">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setForm({ ...p, features: p.features.join('\n'), description: p.description || '' })}
                        >
                          Edit
                        </button>
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => remove(p)}>Delete</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {form ? (
        <Modal title={form.id ? 'Edit plan' : 'New plan'} onClose={() => setForm(null)}>
          <form onSubmit={save}>
            <Field label="Name">
              <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Business" />
            </Field>
            <Field label="Slug" hint="Lowercase letters, numbers and dashes. Cannot clash with another plan.">
              <input required value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} placeholder="business" />
            </Field>
            <Field label="Description">
              <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>

            <div className="grid grid-2">
              <Field label="Price (BDT)">
                <input type="number" min={0} value={form.priceBdt} onChange={(e) => setForm({ ...form, priceBdt: e.target.value })} />
              </Field>
              <Field label="Price (USD)" hint="Used for Stripe.">
                <input type="number" min={0} value={form.priceUsd} onChange={(e) => setForm({ ...form, priceUsd: e.target.value })} />
              </Field>
              <Field label="Period (days)">
                <input type="number" min={1} value={form.intervalDays} onChange={(e) => setForm({ ...form, intervalDays: e.target.value })} />
              </Field>
              <Field label="Trial (days)" hint="0 disables the trial for this plan.">
                <input type="number" min={0} value={form.trialDays} onChange={(e) => setForm({ ...form, trialDays: e.target.value })} />
              </Field>
              <Field label="Max domains">
                <input type="number" min={1} value={form.maxDomains} onChange={(e) => setForm({ ...form, maxDomains: e.target.value })} />
              </Field>
              <Field label="Lookups / month" hint="0 means unlimited.">
                <input type="number" min={0} value={form.monthlyLookups} onChange={(e) => setForm({ ...form, monthlyLookups: e.target.value })} />
              </Field>
            </div>

            <Field label="Features" hint="One per line — shown on the pricing card.">
              <textarea rows={5} value={form.features} onChange={(e) => setForm({ ...form, features: e.target.value })} />
            </Field>
            <Field label="Sort order">
              <input type="number" min={0} value={form.sortOrder} onChange={(e) => setForm({ ...form, sortOrder: e.target.value })} />
            </Field>
            <label className="field" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" style={{ width: 'auto' }} checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
              <span className="small">Visible on the pricing page</span>
            </label>

            <div className="btn-row">
              <button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save plan'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setForm(null)}>Cancel</button>
            </div>
          </form>
        </Modal>
      ) : null}
    </>
  );
}
