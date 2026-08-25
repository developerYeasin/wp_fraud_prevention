import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/**
 * Removes artefacts left by the end-to-end smoke tests: throwaway plans and
 * the @example.com accounts they were run against. Safe to re-run; it only
 * touches rows matching those test patterns.
 */
async function main() {
  const testUsers = await prisma.user.findMany({
    where: { email: { endsWith: '@example.com' } },
    select: { id: true, email: true },
  });

  const testPlans = await prisma.plan.findMany({
    where: { slug: { startsWith: 'tiny' } },
    select: { id: true, slug: true },
  });

  console.log(`Found ${testUsers.length} test account(s), ${testPlans.length} test plan(s).`);

  if (testUsers.length) {
    const ids = testUsers.map((u) => u.id);
    // Usage logs and payments reference users; clear them before the cascade
    // so nothing is left pointing at a deleted row.
    await prisma.usageLog.deleteMany({ where: { userId: { in: ids } } });
    await prisma.payment.deleteMany({ where: { userId: { in: ids } } });
    await prisma.licenseActivation.deleteMany({ where: { license: { userId: { in: ids } } } });
    await prisma.license.deleteMany({ where: { userId: { in: ids } } });
    await prisma.subscription.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    testUsers.forEach((u) => console.log(`  removed account ${u.email}`));
  }

  if (testPlans.length) {
    const ids = testPlans.map((p) => p.id);
    await prisma.payment.deleteMany({ where: { planId: { in: ids } } });
    await prisma.subscription.deleteMany({ where: { planId: { in: ids } } });
    await prisma.plan.deleteMany({ where: { id: { in: ids } } });
    testPlans.forEach((p) => console.log(`  removed plan ${p.slug}`));
  }

  const remaining = await prisma.plan.findMany({
    where: { isActive: true },
    orderBy: { sortOrder: 'asc' },
    select: { slug: true, name: true },
  });
  console.log('Public plans now:', remaining.map((p) => p.name).join(', '));
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
