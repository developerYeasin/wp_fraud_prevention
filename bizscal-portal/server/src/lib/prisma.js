import { PrismaClient } from '@prisma/client';
import { isProd } from '../config.js';

export const prisma = new PrismaClient({
  log: isProd ? ['error'] : ['warn', 'error'],
});

/** Decimal columns come back as Prisma.Decimal — the API should emit numbers. */
export function num(value) {
  if (value === null || value === undefined) return 0;
  return typeof value === 'object' && typeof value.toNumber === 'function'
    ? value.toNumber()
    : Number(value);
}
