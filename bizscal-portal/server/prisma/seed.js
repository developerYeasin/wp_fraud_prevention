import 'dotenv/config';
import argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';
import { config } from '../src/config.js';
import { encrypt, hintOf } from '../src/lib/crypto.js';

const prisma = new PrismaClient();

const PLANS = [
  {
    slug: 'trial',
    name: 'Free Trial',
    description: '7 days on the house. Every fraud layer unlocked, one site.',
    priceBdt: 0,
    priceUsd: 0,
    intervalDays: 7,
    trialDays: 7,
    maxDomains: 1,
    monthlyLookups: 50,
    sortOrder: 0,
    features: ['All fraud prevention layers', 'Community support'],
  },
  {
    slug: 'starter',
    name: 'Starter',
    description: 'For a single store doing steady COD volume.',
    priceBdt: 2500,
    priceUsd: 25,
    intervalDays: 365,
    trialDays: 7,
    maxDomains: 1,
    monthlyLookups: 1000,
    sortOrder: 1,
    features: ['All fraud prevention layers', 'Confirmed-order Meta CAPI', 'Email support'],
  },
  {
    slug: 'business',
    name: 'Business',
    description: 'Multiple stores, higher volume, priority help.',
    priceBdt: 6000,
    priceUsd: 60,
    intervalDays: 365,
    trialDays: 7,
    maxDomains: 3,
    monthlyLookups: 5000,
    sortOrder: 2,
    features: ['Everything in Starter', 'Smart OTP + courier webhooks', 'Priority support'],
  },
  {
    slug: 'agency',
    name: 'Agency',
    description: 'Unlimited lookups for agencies running client stores.',
    priceBdt: 15000,
    priceUsd: 150,
    intervalDays: 365,
    trialDays: 0,
    maxDomains: 10,
    monthlyLookups: 0,
    sortOrder: 3,
    features: ['Everything in Business', 'Dedicated onboarding', 'WhatsApp support'],
  },
];

async function main() {
  console.log('Seeding Bizscal portal…');

  for (const plan of PLANS) {
    await prisma.plan.upsert({
      where: { slug: plan.slug },
      create: plan,
      update: { ...plan },
    });
    console.log(`  plan: ${plan.name}`);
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
