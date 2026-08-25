import { Router } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import { num, prisma } from '../lib/prisma.js';
import { asyncRoute, badRequest, clientIp, notFound } from '../lib/http.js';
import { requireAdmin } from '../middleware/auth.js';
import { encrypt, hintOf } from '../lib/crypto.js';
import { expireOverdue, monthlyUsage, startSubscription } from '../services/licensing.js';
import { rejectPayment, settlePayment } from '../services/payments.js';
import { courierCheck } from '../services/courier.js';
import { shapePlan } from './plans.js';

export const adminRouter = Router();
adminRouter.use(requireAdmin);

async function audit(req, action, target, meta) {
  await prisma.auditLog
    .create({ data: { actorId: req.user.id, action, target: target || null, meta: meta || null, ip: clientIp(req) } })
    .catch(() => {});
}

/* ------------------------------------------------------------------ overview */

adminRouter.get(
  '/overview',
  asyncRoute(async (_req, res) => {
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);

    const [
      users,
      activeSubs,
      trialSubs,
      activeLicenses,
      pendingPayments,
      lookupsThisMonth,
      revenueRows,
      recentPayments,
      recentActivations,
    ] = await Promise.all([
      prisma.user.count({ where: { role: 'CLIENT' } }),
      prisma.subscription.count({ where: { status: 'ACTIVE' } }),
      prisma.subscription.count({ where: { status: 'TRIALING' } }),
      prisma.license.count({ where: { status: 'ACTIVE' } }),
      prisma.payment.count({ where: { status: 'PENDING' } }),
      prisma.usageLog.count({ where: { createdAt: { gte: monthStart }, status: 'ok' } }),
      prisma.payment.findMany({
        where: { status: 'PAID', paidAt: { gte: monthStart }, currency: 'BDT' },
        select: { amount: true },
      }),
      prisma.payment.findMany({
        where: {},
        include: { user: { select: { name: true, email: true } }, plan: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      prisma.licenseActivation.findMany({
        include: { license: { include: { user: { select: { name: true, email: true } } } } },
        orderBy: { activatedAt: 'desc' },
        take: 8,
      }),
    ]);

    res.json({
      stats: {
        users,
        activeSubs,
        trialSubs,
        activeLicenses,
        pendingPayments,
        lookupsThisMonth,
        revenueThisMonthBdt: revenueRows.reduce((sum, p) => sum + num(p.amount), 0),
      },
      recentPayments: recentPayments.map((p) => ({
        id: p.id,
        user: p.user,
        planName: p.plan?.name || null,
        provider: p.provider,
        amount: num(p.amount),
        currency: p.currency,
        status: p.status,
        reference: p.reference,
        createdAt: p.createdAt,
      })),
      recentActivations: recentActivations.map((a) => ({
        id: a.id,
        domain: a.domain,
        status: a.status,
        activatedAt: a.activatedAt,
        lastSeenAt: a.lastSeenAt,
        user: a.license.user,
      })),
    });
  }),
);

/* --------------------------------------------------------------------- users */

adminRouter.get(
  '/users',
  asyncRoute(async (req, res) => {
    const q = String(req.query.q || '').trim();
    const users = await prisma.user.findMany({
      where: q
        ? {
            OR: [
              { email: { contains: q } },
              { name: { contains: q } },
              { company: { contains: q } },
              { phone: { contains: q } },
            ],
          }
        : {},
      include: {
        subscriptions: { include: { plan: true }, orderBy: { createdAt: 'desc' }, take: 1 },
        _count: { select: { licenses: true, payments: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });

    res.json({
      users: users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        company: u.company,
        phone: u.phone,
        role: u.role,
        status: u.status,
        createdAt: u.createdAt,
        lastLoginAt: u.lastLoginAt,
        licenses: u._count.licenses,
        payments: u._count.payments,
        subscription: u.subscriptions[0]
          ? {
              status: u.subscriptions[0].status,
              planName: u.subscriptions[0].plan.name,
              currentPeriodEnd: u.subscriptions[0].currentPeriodEnd,
            }
          : null,
      })),
    });
  }),
);

adminRouter.post(
  '/users',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(120),
        email: z.string().trim().toLowerCase().email(),
        password: z.string().min(8).max(200),
        role: z.enum(['ADMIN', 'CLIENT']).default('CLIENT'),
        company: z.string().trim().max(160).optional(),
        phone: z.string().trim().max(32).optional(),
      })
      .parse(req.body);

    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash: await argon2.hash(input.password),
        role: input.role,
        company: input.company || null,
        phone: input.phone || null,
      },
    });
    await audit(req, 'user.create', user.id);
    res.status(201).json({ user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  }),
);

adminRouter.patch(
  '/users/:id',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(120).optional(),
        company: z.string().trim().max(160).optional(),
        phone: z.string().trim().max(32).optional(),
        role: z.enum(['ADMIN', 'CLIENT']).optional(),
        status: z.enum(['ACTIVE', 'SUSPENDED']).optional(),
        password: z.string().min(8).max(200).optional(),
      })
      .parse(req.body);

    if (req.params.id === req.user.id && (input.role === 'CLIENT' || input.status === 'SUSPENDED')) {
      throw badRequest('You cannot demote or suspend your own account');
    }

    const user = await prisma.user.update({
      where: { id: req.params.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.company !== undefined ? { company: input.company || null } : {}),
        ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
        ...(input.role ? { role: input.role } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.password ? { passwordHash: await argon2.hash(input.password) } : {}),
      },
    });
    await audit(req, 'user.update', user.id, input.password ? { passwordReset: true } : input);
    res.json({ user: { id: user.id, email: user.email, role: user.role, status: user.status } });
  }),
);

/* --------------------------------------------------------------------- plans */

adminRouter.get(
  '/plans',
  asyncRoute(async (_req, res) => {
    const plans = await prisma.plan.findMany({
      include: { _count: { select: { subscriptions: true } } },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    res.json({ plans: plans.map((p) => ({ ...shapePlan(p), subscribers: p._count.subscriptions })) });
  }),
);

const planSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9-]+$/, 'Use lowercase letters, numbers and dashes'),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(2000).optional().or(z.literal('')),
  priceBdt: z.coerce.number().min(0),
  priceUsd: z.coerce.number().min(0),
  intervalDays: z.coerce.number().int().min(1).max(3650),
  trialDays: z.coerce.number().int().min(0).max(365),
  maxDomains: z.coerce.number().int().min(1).max(1000),
  monthlyLookups: z.coerce.number().int().min(0),
  features: z.array(z.string().trim().max(200)).max(30).default([]),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).default(0),
});

adminRouter.post(
  '/plans',
  asyncRoute(async (req, res) => {
    const input = planSchema.parse(req.body);
    const plan = await prisma.plan.create({ data: { ...input, description: input.description || null } });
    await audit(req, 'plan.create', plan.id);
    res.status(201).json({ plan: shapePlan(plan) });
  }),
);

adminRouter.patch(
  '/plans/:id',
  asyncRoute(async (req, res) => {
    const input = planSchema.partial().parse(req.body);
    const plan = await prisma.plan.update({
      where: { id: req.params.id },
      data: { ...input, ...(input.description !== undefined ? { description: input.description || null } : {}) },
    });
    await audit(req, 'plan.update', plan.id);
    res.json({ plan: shapePlan(plan) });
  }),
);

adminRouter.delete(
  '/plans/:id',
  asyncRoute(async (req, res) => {
    const count = await prisma.subscription.count({ where: { planId: req.params.id } });
    if (count > 0) {
      // Deleting would orphan live subscriptions; retiring keeps history intact.
      const plan = await prisma.plan.update({ where: { id: req.params.id }, data: { isActive: false } });
      await audit(req, 'plan.retire', plan.id);
      return res.json({ retired: true, plan: shapePlan(plan) });
    }
    await prisma.plan.delete({ where: { id: req.params.id } });
    await audit(req, 'plan.delete', req.params.id);
    res.json({ deleted: true });
  }),
);

/* ------------------------------------------------------------------ licenses */

adminRouter.get(
  '/licenses',
  asyncRoute(async (req, res) => {
    const q = String(req.query.q || '').trim();
    const licenses = await prisma.license.findMany({
      where: q
        ? {
            OR: [
              { key: { contains: q } },
              { user: { email: { contains: q } } },
              { user: { name: { contains: q } } },
              { activations: { some: { domain: { contains: q } } } },
            ],
          }
        : {},
      include: {
        user: { select: { id: true, name: true, email: true } },
        activations: true,
        subscription: { include: { plan: { select: { name: true } } } },
      },
      orderBy: { issuedAt: 'desc' },
      take: 200,
    });

    const withUsage = await Promise.all(
      licenses.map(async (l) => ({
        id: l.id,
        key: l.key,
        status: l.status,
        maxDomains: l.maxDomains,
        expiresAt: l.expiresAt,
        issuedAt: l.issuedAt,
        notes: l.notes,
        user: l.user,
        planName: l.subscription?.plan?.name || null,
        usage: await monthlyUsage(l.id),
        activations: l.activations.map((a) => ({
          id: a.id,
          domain: a.domain,
          status: a.status,
          lastSeenAt: a.lastSeenAt,
          pluginVersion: a.pluginVersion,
        })),
      })),
    );

    res.json({ licenses: withUsage });
  }),
);

/** Hand a license out directly — resellers, comped accounts, support fixes. */
adminRouter.post(
  '/licenses',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        userId: z.string().min(1),
        planId: z.string().min(1),
        days: z.coerce.number().int().min(1).max(3650).optional(),
        notes: z.string().trim().max(500).optional(),
      })
      .parse(req.body);

    const [user, plan] = await Promise.all([
      prisma.user.findUnique({ where: { id: input.userId } }),
      prisma.plan.findUnique({ where: { id: input.planId } }),
    ]);
    if (!user) throw notFound('User not found');
    if (!plan) throw notFound('Plan not found');

    const { subscription, license } = await startSubscription({
      userId: user.id,
      plan,
      days: input.days,
    });
    if (input.notes) {
      await prisma.license.update({ where: { id: license.id }, data: { notes: input.notes } });
    }
    await audit(req, 'license.issue', license.id, { userId: user.id, planId: plan.id });
    res.status(201).json({ subscription, license });
  }),
);

adminRouter.patch(
  '/licenses/:id',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        status: z.enum(['ACTIVE', 'SUSPENDED', 'EXPIRED', 'REVOKED']).optional(),
        maxDomains: z.coerce.number().int().min(1).max(1000).optional(),
        expiresAt: z.string().datetime().nullable().optional(),
        notes: z.string().trim().max(500).optional(),
      })
      .parse(req.body);

    const license = await prisma.license.update({
      where: { id: req.params.id },
      data: {
        ...(input.status ? { status: input.status } : {}),
        ...(input.maxDomains ? { maxDomains: input.maxDomains } : {}),
        ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt ? new Date(input.expiresAt) : null } : {}),
        ...(input.notes !== undefined ? { notes: input.notes } : {}),
      },
    });
    await audit(req, 'license.update', license.id, input);
    res.json({ license });
  }),
);

adminRouter.delete(
  '/activations/:id',
  asyncRoute(async (req, res) => {
    await prisma.licenseActivation.update({
      where: { id: req.params.id },
      data: { status: 'DEACTIVATED' },
    });
    await audit(req, 'activation.release', req.params.id);
    res.json({ ok: true });
  }),
);

/* ------------------------------------------------------------------ payments */

adminRouter.get(
  '/payments',
  asyncRoute(async (req, res) => {
    const status = String(req.query.status || '').trim();
    const payments = await prisma.payment.findMany({
      where: status ? { status } : {},
      include: {
        user: { select: { id: true, name: true, email: true, phone: true } },
        plan: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({
      payments: payments.map((p) => ({
        id: p.id,
        user: p.user,
        planName: p.plan?.name || null,
        provider: p.provider,
        amount: num(p.amount),
        currency: p.currency,
        status: p.status,
        reference: p.reference,
        senderNumber: p.senderNumber,
        reviewNote: p.reviewNote,
        createdAt: p.createdAt,
        paidAt: p.paidAt,
      })),
    });
  }),
);

/** Approve a manual bKash/Nagad payment — this is what issues the license. */
adminRouter.post(
  '/payments/:id/approve',
  asyncRoute(async (req, res) => {
    const { note } = z.object({ note: z.string().trim().max(500).optional() }).parse(req.body || {});
    const result = await settlePayment(req.params.id, { reviewedById: req.user.id, note });
    await audit(req, 'payment.approve', req.params.id);
    res.json({
      alreadySettled: result.alreadySettled,
      payment: { id: result.payment.id, status: result.payment.status },
      license: result.license ? { id: result.license.id, key: result.license.key } : null,
    });
  }),
);

adminRouter.post(
  '/payments/:id/reject',
  asyncRoute(async (req, res) => {
    const { note } = z.object({ note: z.string().trim().max(500).optional() }).parse(req.body || {});
    const payment = await rejectPayment(req.params.id, { reviewedById: req.user.id, note });
    await audit(req, 'payment.reject', payment.id);
    res.json({ payment: { id: payment.id, status: payment.status } });
  }),
);

/* ------------------------------------------------------------------ api keys */

adminRouter.get(
  '/api-keys',
  asyncRoute(async (_req, res) => {
    const keys = await prisma.apiKey.findMany({ orderBy: { createdAt: 'desc' } });
    // Never return secretEnc — the hint is enough to identify a key.
    res.json({
      keys: keys.map((k) => ({
        id: k.id,
        provider: k.provider,
        label: k.label,
        hint: k.hint,
        isActive: k.isActive,
        lastUsedAt: k.lastUsedAt,
        createdAt: k.createdAt,
      })),
    });
  }),
);

adminRouter.post(
  '/api-keys',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        provider: z.string().trim().min(2).max(40).default('BDCOURIER'),
        label: z.string().trim().min(2).max(120),
        secret: z.string().trim().min(8).max(500),
        isActive: z.boolean().default(true),
      })
      .parse(req.body);

    // Only one key per provider may be live, so the proxy never has to choose.
    if (input.isActive) {
      await prisma.apiKey.updateMany({
        where: { provider: input.provider, isActive: true },
        data: { isActive: false },
      });
    }

    const key = await prisma.apiKey.create({
      data: {
        provider: input.provider,
        label: input.label,
        secretEnc: encrypt(input.secret),
        hint: hintOf(input.secret),
        isActive: input.isActive,
      },
    });
    await audit(req, 'apikey.create', key.id, { provider: key.provider });
    res.status(201).json({
      key: { id: key.id, provider: key.provider, label: key.label, hint: key.hint, isActive: key.isActive },
    });
  }),
);

adminRouter.patch(
  '/api-keys/:id',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        label: z.string().trim().min(2).max(120).optional(),
        secret: z.string().trim().min(8).max(500).optional(),
        isActive: z.boolean().optional(),
      })
      .parse(req.body);

    const current = await prisma.apiKey.findUnique({ where: { id: req.params.id } });
    if (!current) throw notFound('API key not found');

    if (input.isActive === true) {
      await prisma.apiKey.updateMany({
        where: { provider: current.provider, isActive: true, NOT: { id: current.id } },
        data: { isActive: false },
      });
    }

    const key = await prisma.apiKey.update({
      where: { id: req.params.id },
      data: {
        ...(input.label ? { label: input.label } : {}),
        ...(input.secret ? { secretEnc: encrypt(input.secret), hint: hintOf(input.secret) } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await audit(req, 'apikey.update', key.id);
    res.json({ key: { id: key.id, label: key.label, hint: key.hint, isActive: key.isActive } });
  }),
);

adminRouter.delete(
  '/api-keys/:id',
  asyncRoute(async (req, res) => {
    await prisma.apiKey.delete({ where: { id: req.params.id } });
    await audit(req, 'apikey.delete', req.params.id);
    res.json({ deleted: true });
  }),
);

/** Verify a key actually works before clients depend on it. */
adminRouter.post(
  '/api-keys/test',
  asyncRoute(async (req, res) => {
    const { phone } = z.object({ phone: z.string().trim().min(6) }).parse(req.body);
    const result = await courierCheck(phone, { force: true });
    res.json({ ok: true, result });
  }),
);

/* --------------------------------------------------------------------- misc */

adminRouter.get(
  '/usage',
  asyncRoute(async (_req, res) => {
    const logs = await prisma.usageLog.findMany({
      include: {
        user: { select: { name: true, email: true } },
        license: { select: { key: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({
      usage: logs.map((l) => ({
        id: l.id,
        endpoint: l.endpoint,
        status: l.status,
        cached: l.cached,
        createdAt: l.createdAt,
        user: l.user,
        licenseKey: l.license?.key || null,
        meta: l.meta,
      })),
    });
  }),
);

adminRouter.get(
  '/audit',
  asyncRoute(async (_req, res) => {
    const logs = await prisma.auditLog.findMany({
      include: { actor: { select: { name: true, email: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    res.json({ logs });
  }),
);

adminRouter.post(
  '/maintenance/expire',
  asyncRoute(async (req, res) => {
    const result = await expireOverdue();
    await audit(req, 'maintenance.expire', null, result);
    res.json(result);
  }),
);
