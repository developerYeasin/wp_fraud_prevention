import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, isLifetimePlan, money } from '../lib/api.js';
import { Alert, Field, Modal, Spinner, useAsync } from '../components/ui.jsx';

/** Checkout dialog — manual providers collect a TrxID, gateways just redirect. */
function Checkout({ plan, onClose, onDone }) {
  const { data, loading } = useAsync(() => api('/account/payment-methods'));
  const [provider, setProvider] = useState('');
  const [reference, setReference] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const providers = data?.providers || [];
  const selected = providers.find((p) => p.id === provider);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const result = await api('/account/checkout', {
        method: 'POST',
        body: { planId: plan.id, provider, reference, senderNumber },
      });
      if (result.kind === 'redirect' && result.redirectUrl) {
        window.location.href = result.redirectUrl;
        return;
      }
      onDone('Payment submitted. We will activate your license once it is verified — usually within a few hours.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Subscribe to ${plan.name}`} subtitle={`${money(plan.priceBdt)} for ${plan.intervalDays} days`} onClose={onClose}>
      {loading ? (
        <Spinner />
      ) : providers.length === 0 ? (
        <Alert kind="bad">No payment method is enabled yet. Please contact support.</Alert>
      ) : (
        <form onSubmit={submit}>
          <Alert kind="bad">{error}</Alert>

          <Field label="Payment method">
            <select required value={provider} onChange={(e) => setProvider(e.target.value)}>
              <option value="">Choose how you want to pay…</option>
              {providers.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </Field>

          {selected ? <Alert kind="info">{selected.instructions}</Alert> : null}

          {selected?.kind === 'manual' ? (
            <>
              <Field label="Transaction ID (TrxID)" hint="Copy it from your bKash / Nagad confirmation SMS.">
                <input required value={reference} onChange={(e) => setReference(e.target.value)} placeholder="9F3K21ABCD" />
              </Field>
              <Field label="The number you sent from">
                <input value={senderNumber} onChange={(e) => setSenderNumber(e.target.value)} placeholder="01XXXXXXXXX" />
              </Field>
            </>
          ) : null}

          <div className="btn-row" style={{ marginTop: 6 }}>
            <button className="btn" disabled={busy || !provider}>
              {busy ? 'Submitting…' : selected?.kind === 'manual' ? 'Submit payment' : 'Continue to payment'}
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export default function Plans() {
  const navigate = useNavigate();
  const plans = useAsync(() => api('/plans'));
  const dashboard = useAsync(() => api('/account/dashboard'));
  const [checkout, setCheckout] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');

  if (plans.loading || dashboard.loading) return <Spinner />;
  if (plans.error) return <Alert kind="bad">{plans.error}</Alert>;

  const currentPlanId = dashboard.data?.subscription?.plan?.id;
  const trialUsed = dashboard.data?.stats?.trialUsed;

  const startTrial = async (plan) => {
    setBusy(plan.id);
    setError('');
    try {
      const result = await api('/account/trial', { method: 'POST', body: { planId: plan.id } });
      setNotice(`Trial started. Your license key is ${result.license.key}`);
      await dashboard.reload();
      navigate('/licenses');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy('');
    }
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Plans</h1>
          <p className="page-sub">Start with a free trial, then pay once for a lifetime license.</p>
        </div>
      </div>

      {notice ? <Alert kind="good">{notice}</Alert> : null}
      {error ? <Alert kind="bad">{error}</Alert> : null}

      <div className="grid grid-3">
        {plans.data.plans.map((plan) => {
          const isCurrent = plan.id === currentPlanId;
          const free = plan.priceBdt === 0;
          return (
            <div className={`plan${isCurrent ? ' current' : ''}`} key={plan.id}>
              <div className="card-head" style={{ marginBottom: 0 }}>
                <h2>{plan.name}</h2>
                {isCurrent ? <span className="badge badge-good">current</span> : null}
              </div>
              <div className="plan-price">
                {free ? 'Free' : money(plan.priceBdt)}
                {!free ? (
                  <span className="small muted" style={{ fontWeight: 400 }}>
                    {isLifetimePlan(plan) ? ' one-time' : ` / ${plan.intervalDays === 365 ? 'year' : `${plan.intervalDays} days`}`}
                  </span>
                ) : null}
              </div>
              {plan.priceUsd > 0 ? <div className="small muted">≈ {money(plan.priceUsd, 'USD')} international</div> : null}
              {plan.description ? <p className="small muted" style={{ marginTop: 8 }}>{plan.description}</p> : null}

              <ul className="plan-features">
                <li>{plan.maxDomains === 1 ? '1 website' : `${plan.maxDomains} websites`}</li>
                {isLifetimePlan(plan) ? <li>Never expires</li> : null}
                <li>
                  {plan.monthlyLookups
                    ? `${plan.monthlyLookups.toLocaleString()} courier lookups / month`
                    : 'Unlimited courier lookups'}
                </li>
                {plan.features.map((f) => <li key={f}>{f}</li>)}
              </ul>

              {free ? (
                <button
                  className="btn btn-ghost"
                  disabled={trialUsed || busy === plan.id}
                  onClick={() => startTrial(plan)}
                >
                  {trialUsed ? 'Trial already used' : busy === plan.id ? 'Starting…' : 'Start free trial'}
                </button>
              ) : (
                <div className="btn-row">
                  <button className="btn" onClick={() => setCheckout(plan)}>
                    {isCurrent ? 'Renew' : isLifetimePlan(plan) ? 'Buy lifetime' : 'Subscribe'}
                  </button>
                  {plan.trialDays > 0 && !trialUsed ? (
                    <button className="btn btn-ghost" disabled={busy === plan.id} onClick={() => startTrial(plan)}>
                      {busy === plan.id ? 'Starting…' : `Try ${plan.trialDays} days free`}
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {checkout ? (
        <Checkout
          plan={checkout}
          onClose={() => setCheckout(null)}
          onDone={(message) => {
            setCheckout(null);
            setNotice(message);
            dashboard.reload();
          }}
        />
      ) : null}
    </>
  );
}
