import { Router } from 'express';
import { num, prisma } from '../lib/prisma.js';
import { asyncRoute } from '../lib/http.js';

export const plansRouter = Router();

export function shapePlan(plan) {
  return {
    id: plan.id,
    slug: plan.slug,
    name: plan.name,
    description: plan.description,
    priceBdt: num(plan.priceBdt),
    priceUsd: num(plan.priceUsd),
    intervalDays: plan.intervalDays,
    trialDays: plan.trialDays,
    maxDomains: plan.maxDomains,
    monthlyLookups: plan.monthlyLookups,
    features: Array.isArray(plan.features) ? plan.features : [],
    isActive: plan.isActive,
    sortOrder: plan.sortOrder,
  };
}

/** Public pricing table. */
plansRouter.get(
  '/',
  asyncRoute(async (_req, res) => {
    const plans = await prisma.plan.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: 'asc' }, { priceBdt: 'asc' }],
    });
    res.json({ plans: plans.map(shapePlan) });
  }),
);
