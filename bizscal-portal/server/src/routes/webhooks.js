import { Router } from 'express';
import { config } from '../config.js';
import { prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/http.js';
import { settlePayment } from '../services/payments.js';

export const webhookRouter = Router();

/* --------------------------------------------------------------- sslcommerz */

/** Confirm the amount and status with SSLCommerz itself — never trust the POST. */
async function validateSslcommerz(valId) {
  const { storeId, storePassword, sandbox } = config.payments.sslcommerz;
  const base = sandbox ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com';
  const url = `${base}/validator/api/validationserverAPI.php?val_id=${encodeURIComponent(
    valId,
  )}&store_id=${encodeURIComponent(storeId)}&store_passwd=${encodeURIComponent(storePassword)}&format=json`;

  const response = await fetch(url);
  return response.json().catch(() => null);
}

async function handleSslcommerz(body) {
  const tranId = body.tran_id;
  const valId = body.val_id;
  if (!tranId) return { ok: false, reason: 'no_tran_id' };

  const payment = await prisma.payment.findUnique({ where: { id: tranId } });
  if (!payment) return { ok: false, reason: 'unknown_payment' };
  if (payment.status === 'PAID') return { ok: true, alreadySettled: true };

  if (!valId) {
    await prisma.payment.update({
      where: { id: payment.id },
      data: { status: 'FAILED', meta: { gateway: body } },
    });
    return { ok: false, reason: 'no_val_id' };
  }

  const validation = await validateSslcommerz(valId);
  const validStatus = validation && ['VALID', 'VALIDATED'].includes(validation.status);
  const amountOk = validation && Number(validation.amount) >= Number(payment.amount);

  if (!validStatus || !amountOk) {
    await prisma.payment.update({
      where: { id: payment.id },
      data: { status: 'FAILED', meta: { validation } },
    });
    return { ok: false, reason: 'validation_failed' };
  }

  await settlePayment(payment.id, { providerRef: valId });
  return { ok: true };
}

webhookRouter.post(
  '/payments/sslcommerz/ipn',
  asyncRoute(async (req, res) => {
    const result = await handleSslcommerz(req.body || {});
    res.json(result);
  }),
);

/** Browser return leg — settle, then bounce the customer back to the portal. */
webhookRouter.all(
  '/payments/sslcommerz/callback',
  asyncRoute(async (req, res) => {
    const body = { ...(req.query || {}), ...(req.body || {}) };
    let outcome = 'cancelled';

    if (body.status === 'success' || body.status === 'VALID' || body.status === 'VALIDATED') {
      const result = await handleSslcommerz(body);
      outcome = result.ok ? 'success' : 'failed';
    } else if (body.status === 'fail') {
      outcome = 'failed';
    }

    res.redirect(`${config.webUrl}/billing?payment=${outcome}`);
  }),
);

/* ------------------------------------------------------------------- stripe */

webhookRouter.post(
  '/payments/stripe/webhook',
  asyncRoute(async (req, res) => {
    const { secretKey, webhookSecret } = config.payments.stripe;
    if (!secretKey) return res.status(400).json({ error: 'Stripe is not configured' });

    const { default: Stripe } = await import('stripe');
    const stripe = new Stripe(secretKey);

    let event;
    if (webhookSecret) {
      try {
        // req.body is the raw Buffer here — see the express.raw mount in index.js.
        event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], webhookSecret);
      } catch (err) {
        return res.status(400).json({ error: `Signature check failed: ${err.message}` });
      }
    } else {
      event = JSON.parse(req.body.toString('utf8'));
    }

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object;
      const paymentId = session.metadata?.paymentId || session.client_reference_id;
      if (paymentId) {
        await settlePayment(paymentId, { providerRef: session.payment_intent || session.id }).catch((err) =>
          console.error('[stripe] settle failed', err.message),
        );
      }
    }

    res.json({ received: true });
  }),
);
