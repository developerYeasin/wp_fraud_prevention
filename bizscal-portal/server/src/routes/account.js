import { Router } from 'express';
import { z } from 'zod';
import { num, prisma } from '../lib/prisma.js';
import { asyncRoute, badRequest, notFound } from '../lib/http.js';
import { requireAuth } from '../middleware/auth.js';
import { monthlyUsage } from '../services/licensing.js';
import { availableProviders, createCheckout, startTrial } from '../services/payments.js';
import { shapePlan } from './plans.js';

export const accountRouter = Router();
accountRouter.use(requireAuth);

export function shapeLicense(license, usage) {
  return {
    id: license.id,
    key: license.key,
    status: license.status,
    maxDomains: license.maxDomains,
    expiresAt: license.expiresAt,
    issuedAt: license.issuedAt,
    notes: license.notes,
    activations: (license.activations || []).map((a) => ({
      id: a.id,
      domain: a.domain,
      siteUrl: a.siteUrl,
      status: a.status,
      pluginVersion: a.pluginVersion,
      wpVersion: a.wpVersion,
      activatedAt: a.activatedAt,
      lastSeenAt: a.lastSeenAt,
    })),
    ...(usage !== undefined ? { usage } : {}),
  };
}

/** Everything the client dashboard needs in one round trip. */
accountRouter.get(
  '/dashboard',
  asyncRoute(async (req, res) => {
    const subscription = await prisma.subscription.findFirst({
      where: { userId: req.user.id },
      include: { plan: true, license: { include: { activations: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const licenses = await prisma.license.findMany({
      where: { userId: req.user.id },
      include: { activations: true },
      orderBy: { issuedAt: 'desc' },
    });

    const withUsage = await Promise.all(
      licenses.map(async (l) => shapeLicense(l, await monthlyUsage(l.id))),
    );

    const recentPayments = await prisma.payment.findMany({
      where: { userId: req.user.id },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });

    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);

    const lookupsThisMonth = await prisma.usageLog.count({
      where: { userId: req.user.id, createdAt: { gte: monthStart }, status: 'ok' },
    });

    const account = await prisma.user.findUnique({
      where: { id: req.user.id },
      select: { trialUsedAt: true },
    });

    res.json({
      subscription: subscription
        ? {
            id: subscription.id,
            status: subscription.status,
            startedAt: subscription.startedAt,
            currentPeriodEnd: subscription.currentPeriodEnd,
            trialEndsAt: subscription.trialEndsAt,
            autoRenew: subscription.autoRenew,
            plan: shapePlan(subscription.plan),
          }
        : null,
      licenses: withUsage,
      payments: recentPayments.map((p) => ({
        id: p.id,
        provider: p.provider,
        amount: num(p.amount),
        currency: p.currency,
        status: p.status,
        reference: p.reference,
        planName: p.plan?.name || null,
        createdAt: p.createdAt,
        paidAt: p.paidAt,
      })),
      stats: {
        lookupsThisMonth,
        activeDomains: withUsage.reduce(
          (sum, l) => sum + l.activations.filter((a) => a.status === 'ACTIVE').length,
          0,
        ),
        trialUsed: Boolean(account?.trialUsedAt),
      },
    });
  }),
);

accountRouter.get(
  '/licenses',
  asyncRoute(async (req, res) => {
    const licenses = await prisma.license.findMany({
      where: { userId: req.user.id },
      include: { activations: true, subscription: { include: { plan: true } } },
      orderBy: { issuedAt: 'desc' },
    });
    const shaped = await Promise.all(
      licenses.map(async (l) => ({
        ...shapeLicense(l, await monthlyUsage(l.id)),
        plan: l.subscription?.plan ? shapePlan(l.subscription.plan) : null,
      })),
    );
    res.json({ licenses: shaped });
  }),
);

/** Release a domain so the seat can be used on another site. */
accountRouter.delete(
  '/activations/:id',
  asyncRoute(async (req, res) => {
    const activation = await prisma.licenseActivation.findUnique({
      where: { id: req.params.id },
      include: { license: true },
    });
    if (!activation || activation.license.userId !== req.user.id) throw notFound('Activation not found');

    await prisma.licenseActivation.update({
      where: { id: activation.id },
      data: { status: 'DEACTIVATED' },
    });
    res.json({ ok: true });
  }),
);

accountRouter.get(
  '/usage',
  asyncRoute(async (req, res) => {
    const logs = await prisma.usageLog.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    res.json({
      usage: logs.map((l) => ({
        id: l.id,
        endpoint: l.endpoint,
        status: l.status,
        cached: l.cached,
        createdAt: l.createdAt,
        meta: l.meta,
      })),
    });
  }),
);

accountRouter.get(
  '/payments',
  asyncRoute(async (req, res) => {
    const payments = await prisma.payment.findMany({
      where: { userId: req.user.id },
      include: { plan: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json({
      payments: payments.map((p) => ({
        id: p.id,
        provider: p.provider,
        amount: num(p.amount),
        currency: p.currency,
        status: p.status,
        reference: p.reference,
        senderNumber: p.senderNumber,
        reviewNote: p.reviewNote,
        planName: p.plan?.name || null,
        createdAt: p.createdAt,
        paidAt: p.paidAt,
      })),
    });
  }),
);

accountRouter.get(
  '/payment-methods',
  asyncRoute(async (_req, res) => {
    res.json({ providers: availableProviders() });
  }),
);

accountRouter.post(
  '/trial',
  asyncRoute(async (req, res) => {
    const { planId } = z.object({ planId: z.string().min(1) }).parse(req.body);
    const plan = await prisma.plan.findUnique({ where: { id: planId } });
    if (!plan || !plan.isActive) throw notFound('Plan not found');

    const { subscription, license } = await startTrial({ userId: req.user.id, plan });
    res.status(201).json({ subscription, license: shapeLicense({ ...license, activations: [] }) });
  }),
);

accountRouter.post(
  '/checkout',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        planId: z.string().min(1),
        provider: z.enum(['MANUAL_BKASH', 'MANUAL_NAGAD', 'MANUAL_BANK', 'SSLCOMMERZ', 'STRIPE']),
        reference: z.string().trim().max(120).optional(),
        senderNumber: z.string().trim().max(32).optional(),
      })
      .parse(req.body);

    const plan = await prisma.plan.findUnique({ where: { id: input.planId } });
    if (!plan || !plan.isActive) throw notFound('Plan not found');
    if (num(plan.priceBdt) <= 0 && input.provider !== 'MANUAL_BANK') {
      throw badRequest('This plan is free — start the trial instead');
    }

    const current = await prisma.subscription.findFirst({
      where: { userId: req.user.id, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE', 'EXPIRED'] } },
      orderBy: { createdAt: 'desc' },
    });

    const result = await createCheckout({
      user: req.user,
      plan,
      provider: input.provider,
      reference: input.reference,
      senderNumber: input.senderNumber,
      subscriptionId: current?.id,
    });

    res.status(201).json({
      kind: result.kind,
      redirectUrl: result.redirectUrl || null,
      payment: {
        id: result.payment.id,
        status: result.payment.status,
        amount: num(result.payment.amount),
        currency: result.payment.currency,
      },
    });
  }),
);

accountRouter.post(
  '/subscription/cancel',
  asyncRoute(async (req, res) => {
    const subscription = await prisma.subscription.findFirst({
      where: { userId: req.user.id, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (!subscription) throw notFound('You have no active subscription');

    // Cancelling stops renewal — the license keeps working until the period ends.
    const updated = await prisma.subscription.update({
      where: { id: subscription.id },
      data: { status: 'CANCELLED', cancelledAt: new Date(), autoRenew: false },
    });
    res.json({ subscription: updated });
  }),
);
