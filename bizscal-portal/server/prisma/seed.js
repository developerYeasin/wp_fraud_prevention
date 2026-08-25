import 'dotenv/config';
import argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';
import { config } from '../src/config.js';
import { encrypt, hintOf } from '../src/lib/crypto.js';

const prisma = new PrismaClient();

/**
 * A one-time purchase still needs an end date, because entitlement is derived
 * from `currentPeriodEnd`. A century out is "lifetime" in every practical
 * sense, and the UI renders anything past LIFETIME_THRESHOLD_DAYS as such.
 */
const LIFETIME_DAYS = 36500;

const PLANS = [
  {
    slug: 'trial',
    name: 'Free Trial',
    description: '3 days on the house. Every fraud layer unlocked, one site.',
    priceBdt: 0,
    priceUsd: 0,
    intervalDays: 3,
    trialDays: 3,
    maxDomains: 1,
    monthlyLookups: 30,
    sortOrder: 0,
    features: ['All fraud prevention layers', 'Confirmed-order Meta CAPI', 'Community support'],
  },
  {
    slug: 'lifetime',
    name: 'Lifetime',
    description: 'Pay once, use forever. No renewals, no subscription.',
    priceBdt: 500,
    priceUsd: 5,
    intervalDays: LIFETIME_DAYS,
    trialDays: 3,
    maxDomains: 1,
    monthlyLookups: 1000,
    sortOrder: 1,
    features: [
      'One-time payment — no renewals',
      'All fraud prevention layers',
      'Confirmed-order Meta CAPI',
      'Smart OTP + courier webhooks',
      'Priority support',
    ],
  },
];

/** Slugs that used to ship but are no longer offered. */
const RETIRED = ['starter', 'business', 'agency'];

async function main() {
  console.log('Seeding Bizscal portal…');

  for (const plan of PLANS) {
    await prisma.plan.upsert({ where: { slug: plan.slug }, create: plan, update: { ...plan } });
    console.log(`  plan: ${plan.name}`);
  }

  // Hide withdrawn plans rather than deleting them — existing subscriptions
  // still point at their rows and must keep resolving.
  for (const slug of RETIRED) {
    const plan = await prisma.plan.findUnique({ where: { slug }, select: { id: true, isActive: true } });
    if (!plan) continue;

    const subs = await prisma.subscription.count({ where: { planId: plan.id } });
    if (subs === 0) {
      await prisma.plan.delete({ where: { id: plan.id } });
      console.log(`  removed retired plan: ${slug}`);
    } else if (plan.isActive) {
      await prisma.plan.update({ where: { id: plan.id }, data: { isActive: false } });
      console.log(`  retired plan (kept, ${subs} subscriber(s)): ${slug}`);
    }
  }

  const existingAdmin = await prisma.user.findUnique({ where: { email: config.admin.email } });
  if (existingAdmin) {
    console.log(`  admin already exists: ${config.admin.email}`);
  } else {
    await prisma.user.create({
      data: {
        email: config.admin.email,
        name: config.admin.name,
        passwordHash: await argon2.hash(config.admin.password),
        role: 'ADMIN',
      },
    });
    console.log(`  admin created: ${config.admin.email} / ${config.admin.password}`);
  }

  if (config.bdcourier.key) {
    const existing = await prisma.apiKey.findFirst({ where: { provider: 'BDCOURIER' } });
    if (!existing) {
      await prisma.apiKey.create({
        data: {
          provider: 'BDCOURIER',
          label: 'bdcourier.com (seeded from .env)',
          secretEnc: encrypt(config.bdcourier.key),
          hint: hintOf(config.bdcourier.key),
          isActive: true,
        },
      });
      console.log('  bdcourier key imported from .env');
    }
  }

  console.log('Done.');
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
