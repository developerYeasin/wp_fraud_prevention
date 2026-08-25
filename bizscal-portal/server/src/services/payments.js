import { config } from '../config.js';
import { num, prisma } from '../lib/prisma.js';
import { ApiError } from '../lib/http.js';
import { renewSubscription, startSubscription } from './licensing.js';

const MANUAL_PROVIDERS = new Set(['MANUAL_BKASH', 'MANUAL_NAGAD', 'MANUAL_BANK']);

/** Which checkout options this deployment can actually offer right now. */
export function availableProviders() {
  const { manual, sslcommerz, stripe } = config.payments;
  const out = [];

  if (manual.bkash) {
    out.push({
      id: 'MANUAL_BKASH',
      label: 'bKash (manual)',
      kind: 'manual',
      instructions: `Send Money to ${manual.bkash}, then submit the TrxID below. We activate within a few hours.`,
      receiver: manual.bkash,
    });
  }
  if (manual.nagad) {
    out.push({
      id: 'MANUAL_NAGAD',
      label: 'Nagad (manual)',
      kind: 'manual',
      instructions: `Send Money to ${manual.nagad}, then submit the TrxID below. We activate within a few hours.`,
      receiver: manual.nagad,
    });
  }
  if (manual.bank) {
    out.push({
      id: 'MANUAL_BANK',
      label: 'Bank transfer',
      kind: 'manual',
      instructions: manual.bank,
      receiver: '',
    });
  }
  if (sslcommerz.storeId && sslcommerz.storePassword) {
    out.push({
      id: 'SSLCOMMERZ',
      label: 'Card / bKash / Nagad (SSLCommerz)',
      kind: 'redirect',
      instructions: 'You will be redirected to SSLCommerz to complete the payment.',
    });
  }
  if (stripe.secretKey) {
    out.push({
      id: 'STRIPE',
      label: 'International card (Stripe)',
      kind: 'redirect',
      instructions: 'You will be redirected to Stripe Checkout.',
    });
  }

  return out;
}

function assertProviderEnabled(provider) {
  if (!availableProviders().some((p) => p.id === provider)) {
    throw new ApiError(400, `Payment method ${provider} is not enabled on this platform`);
  }
}

/**
 * Give a user their trial subscription. One trial per account, ever — otherwise
 * anyone can loop trials forever by cancelling.
 */
export async function startTrial({ userId, plan }) {
  if (plan.trialDays <= 0) throw new ApiError(400, 'This plan has no trial');

  // A renewal clears trialEndsAt, so the flag lives on the user instead.
  const account = await prisma.user.findUnique({ where: { id: userId }, select: { trialUsedAt: true } });
  if (account?.trialUsedAt) throw new ApiError(409, 'You have already used your free trial');

  const active = await prisma.subscription.findFirst({
    where: { userId, status: { in: ['TRIALING', 'ACTIVE'] } },
    select: { id: true },
  });
  if (active) throw new ApiError(409, 'You already have an active subscription');

  const { subscription, license } = await startSubscription({ userId, plan, trial: true });
  await prisma.user.update({ where: { id: userId }, data: { trialUsedAt: new Date() } });

  await prisma.payment.create({
    data: {
      userId,
      planId: plan.id,
      subscriptionId: subscription.id,
      provider: 'FREE_TRIAL',
      amount: 0,
      currency: 'BDT',
      status: 'PAID',
      paidAt: new Date(),
      reference: 'trial',
    },
  });

  return { subscription, license };
}

/**
 * Record an intent to pay. Manual providers land as PENDING for an admin to
 * approve; gateway providers get a redirect URL to follow.
 */
export async function createCheckout({ user, plan, provider, reference, senderNumber, subscriptionId }) {
  assertProviderEnabled(provider);

  const amount = num(plan.priceBdt);
  const payment = await prisma.payment.create({
    data: {
      userId: user.id,
      planId: plan.id,
      subscriptionId: subscriptionId || null,
      provider,
      amount: provider === 'STRIPE' ? num(plan.priceUsd) : amount,
      currency: provider === 'STRIPE' ? 'USD' : 'BDT',
      status: 'PENDING',
      reference: reference || null,
      senderNumber: senderNumber || null,
    },
  });

  if (MANUAL_PROVIDERS.has(provider)) {
    if (!reference) {
      await prisma.payment.delete({ where: { id: payment.id } });
      throw new ApiError(400, 'Please enter the transaction ID from your payment app');
    }
    return { payment, kind: 'manual' };
  }

  if (provider === 'SSLCOMMERZ') {
    const redirectUrl = await sslcommerzSession({ user, plan, payment });
    return { payment, kind: 'redirect', redirectUrl };
  }

  if (provider === 'STRIPE') {
    const redirectUrl = await stripeSession({ user, plan, payment });
    return { payment, kind: 'redirect', redirectUrl };
  }

  throw new ApiError(400, 'Unsupported payment provider');
}

async function sslcommerzSession({ user, plan, payment }) {
  const { storeId, storePassword, sandbox } = config.payments.sslcommerz;
  const base = sandbox ? 'https://sandbox.sslcommerz.com' : 'https://securepay.sslcommerz.com';

  const form = new URLSearchParams({
    store_id: storeId,
    store_passwd: storePassword,
    total_amount: String(num(plan.priceBdt)),
    currency: 'BDT',
    tran_id: payment.id,
    success_url: `${config.appUrl}/api/payments/sslcommerz/callback?status=success`,
    fail_url: `${config.appUrl}/api/payments/sslcommerz/callback?status=fail`,
    cancel_url: `${config.appUrl}/api/payments/sslcommerz/callback?status=cancel`,
    ipn_url: `${config.appUrl}/api/payments/sslcommerz/ipn`,
    cus_name: user.name,
    cus_email: user.email,
    cus_phone: user.phone || '01700000000',
    cus_add1: user.company || 'N/A',
    cus_city: 'Dhaka',
    cus_country: 'Bangladesh',
    shipping_method: 'NO',
    product_name: plan.name,
    product_category: 'software',
    product_profile: 'general',
  });

  const response = await fetch(`${base}/gwprocess/v4/api.php`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  });
  const data = await response.json().catch(() => null);

  if (!data || data.status !== 'SUCCESS' || !data.GatewayPageURL) {
    await prisma.payment.update({
      where: { id: payment.id },
      data: { status: 'FAILED', meta: { error: data?.failedreason || 'session failed' } },
    });
    throw new ApiError(502, data?.failedreason || 'Could not start an SSLCommerz session');
  }

  await prisma.payment.update({
    where: { id: payment.id },
    data: { providerRef: data.sessionkey, meta: { gatewayUrl: data.GatewayPageURL } },
  });

  return data.GatewayPageURL;
}

async function stripeSession({ user, plan, payment }) {
  const { default: Stripe } = await import('stripe');
  const stripe = new Stripe(config.payments.stripe.secretKey);

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    customer_email: user.email,
    client_reference_id: payment.id,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'usd',
          unit_amount: Math.round(num(plan.priceUsd) * 100),
          product_data: { name: `${plan.name} — Bizscal Fraud Prevention` },
        },
      },
    ],
    success_url: `${config.webUrl}/billing?payment=success`,
    cancel_url: `${config.webUrl}/billing?payment=cancelled`,
    metadata: { paymentId: payment.id, planId: plan.id, userId: user.id },
  });

  await prisma.payment.update({
    where: { id: payment.id },
    data: { providerRef: session.id },
  });

  return session.url;
}

/**
 * The single place a payment turns into entitlement. Idempotent: calling it
 * twice for the same payment does not double-extend the subscription.
 */
export async function settlePayment(paymentId, { providerRef, reviewedById, note } = {}) {
  const payment = await prisma.payment.findUnique({
    where: { id: paymentId },
    include: { plan: true, user: true },
  });
  if (!payment) throw new ApiError(404, 'Payment not found');
  if (payment.status === 'PAID') return { payment, alreadySettled: true };
  if (!payment.plan) throw new ApiError(400, 'This payment is not attached to a plan');

  const existing = await prisma.subscription.findFirst({
    where: { userId: payment.userId, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'EXPIRED'] } },
    orderBy: { createdAt: 'desc' },
  });

  let subscription;
  let license;

  if (existing) {
    subscription = await renewSubscription(existing.id, payment.plan);
    license = await prisma.license.findUnique({ where: { subscriptionId: subscription.id } });
  } else {
    const created = await startSubscription({ userId: payment.userId, plan: payment.plan });
    subscription = created.subscription;
    license = created.license;
  }

  const updated = await prisma.payment.update({
    where: { id: payment.id },
    data: {
      status: 'PAID',
      paidAt: new Date(),
      subscriptionId: subscription.id,
      providerRef: providerRef || payment.providerRef,
      reviewedById: reviewedById || null,
      reviewNote: note || null,
    },
  });

  return { payment: updated, subscription, license, alreadySettled: false };
}

export async function rejectPayment(paymentId, { reviewedById, note }) {
  const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!payment) throw new ApiError(404, 'Payment not found');
  if (payment.status === 'PAID') throw new ApiError(409, 'This payment is already settled');

  return prisma.payment.update({
    where: { id: paymentId },
    data: { status: 'REJECTED', reviewedById, reviewNote: note || null },
  });
}
