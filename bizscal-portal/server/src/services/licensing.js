import { prisma } from '../lib/prisma.js';
import { generateLicenseKey } from '../lib/crypto.js';
import { addDays } from '../lib/http.js';

/** A license key must be unique; retry on the astronomically unlikely clash. */
async function uniqueKey() {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const key = generateLicenseKey();
    const existing = await prisma.license.findUnique({ where: { key }, select: { id: true } });
    if (!existing) return key;
  }
  throw new Error('Could not allocate a unique license key');
}

/**
 * Start a subscription and issue its license in one shot.
 *
 * @param {object} opts
 * @param {string} opts.userId
 * @param {object} opts.plan       Plan row.
 * @param {boolean} opts.trial     Start in the trial window instead of paid.
 * @param {number} [opts.days]     Override the paid period length.
 */
export async function startSubscription({ userId, plan, trial = false, days }) {
  const now = new Date();
  const periodDays = trial ? plan.trialDays : (days ?? plan.intervalDays);
  const periodEnd = addDays(now, periodDays);

  return prisma.$transaction(async (tx) => {
    const subscription = await tx.subscription.create({
      data: {
        userId,
        planId: plan.id,
        status: trial ? 'TRIALING' : 'ACTIVE',
        startedAt: now,
        currentPeriodEnd: periodEnd,
        trialEndsAt: trial ? periodEnd : null,
      },
    });

    const license = await tx.license.create({
      data: {
        key: await uniqueKey(),
        userId,
        subscriptionId: subscription.id,
        status: 'ACTIVE',
        maxDomains: plan.maxDomains,
        expiresAt: periodEnd,
      },
    });

    return { subscription, license };
  });
}

/** Extend an existing subscription by one plan interval and revive its license. */
export async function renewSubscription(subscriptionId, plan) {
  const subscription = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
    include: { license: true },
  });
  if (!subscription) throw new Error('Subscription not found');

  // Renewing early should add to the remaining time, not throw it away.
  const base =
    subscription.currentPeriodEnd > new Date() ? subscription.currentPeriodEnd : new Date();
  const periodEnd = addDays(base, plan.intervalDays);

  return prisma.$transaction(async (tx) => {
    const updated = await tx.subscription.update({
      where: { id: subscriptionId },
      data: {
        status: 'ACTIVE',
        planId: plan.id,
        currentPeriodEnd: periodEnd,
        trialEndsAt: null,
        cancelledAt: null,
      },
    });

    if (subscription.license) {
      await tx.license.update({
        where: { id: subscription.license.id },
        data: { status: 'ACTIVE', expiresAt: periodEnd, maxDomains: plan.maxDomains },
      });
    } else {
      await tx.license.create({
        data: {
          key: await uniqueKey(),
          userId: subscription.userId,
          subscriptionId,
          status: 'ACTIVE',
          maxDomains: plan.maxDomains,
          expiresAt: periodEnd,
        },
      });
    }

    return updated;
  });
}

/**
 * Resolve a license key to its live entitlement state.
 * Returns { ok: false, reason } instead of throwing, so callers can shape
 * their own response.
 */
export async function resolveLicense(key) {
  if (!key) return { ok: false, reason: 'missing_key', message: 'No license key supplied' };

  const license = await prisma.license.findUnique({
    where: { key: String(key).trim().toUpperCase() },
    include: {
      user: { select: { id: true, email: true, name: true, status: true } },
      subscription: { include: { plan: true } },
      activations: { where: { status: 'ACTIVE' } },
    },
  });

  if (!license) return { ok: false, reason: 'invalid', message: 'License key not recognised' };
  if (license.user.status === 'SUSPENDED') {
    return { ok: false, reason: 'account_suspended', message: 'This account is suspended', license };
  }
  if (license.status === 'REVOKED') {
    return { ok: false, reason: 'revoked', message: 'This license has been revoked', license };
  }
  if (license.status === 'SUSPENDED') {
    return { ok: false, reason: 'suspended', message: 'This license is suspended', license };
  }
  if (license.expiresAt && license.expiresAt < new Date()) {
    return { ok: false, reason: 'expired', message: 'This license has expired', license };
  }

  return { ok: true, license };
}

/** Sweep expired subscriptions/licenses. Safe to call repeatedly. */
export async function expireOverdue() {
  const now = new Date();

  const subs = await prisma.subscription.updateMany({
    where: { currentPeriodEnd: { lt: now }, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] } },
    data: { status: 'EXPIRED' },
  });

  const lics = await prisma.license.updateMany({
    where: { expiresAt: { lt: now }, status: 'ACTIVE' },
    data: { status: 'EXPIRED' },
  });

  return { subscriptions: subs.count, licenses: lics.count };
}

/** Lookups consumed by this license in the current calendar month. */
export async function monthlyUsage(licenseId) {
  const start = new Date();
  start.setUTCDate(1);
  start.setUTCHours(0, 0, 0, 0);

  return prisma.usageLog.count({
    where: { licenseId, createdAt: { gte: start }, status: 'ok' },
  });
}
