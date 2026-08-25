import { Router } from 'express';
import argon2 from 'argon2';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute, badRequest, clientIp, unauthorized } from '../lib/http.js';
import { requireAuth, signToken } from '../middleware/auth.js';

export const authRouter = Router();

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(120),
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
  password: z.string().min(8, 'Use at least 8 characters').max(200),
  company: z.string().trim().max(160).optional().or(z.literal('')),
  phone: z.string().trim().max(32).optional().or(z.literal('')),
});

const publicUser = (user) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  company: user.company,
  phone: user.phone,
  role: user.role,
  status: user.status,
});

authRouter.post(
  '/register',
  asyncRoute(async (req, res) => {
    const input = registerSchema.parse(req.body);

    const existing = await prisma.user.findUnique({ where: { email: input.email }, select: { id: true } });
    if (existing) throw badRequest('An account with that email already exists');

    // The very first account to register owns the platform.
    const userCount = await prisma.user.count();

    const user = await prisma.user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash: await argon2.hash(input.password),
        company: input.company || null,
        phone: input.phone || null,
        role: userCount === 0 ? 'ADMIN' : 'CLIENT',
      },
    });

    await prisma.auditLog.create({
      data: { actorId: user.id, action: 'user.register', target: user.id, ip: clientIp(req) },
    });

    res.status(201).json({ token: signToken(user), user: publicUser(user) });
  }),
);

authRouter.post(
  '/login',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        email: z.string().trim().toLowerCase().email('Enter a valid email'),
        password: z.string().min(1, 'Enter your password'),
      })
      .parse(req.body);

    const user = await prisma.user.findUnique({ where: { email: input.email } });
    // Same message either way — never confirm which half was wrong.
    const invalid = unauthorized('Email or password is incorrect');
    if (!user) throw invalid;

    const ok = await argon2.verify(user.passwordHash, input.password).catch(() => false);
    if (!ok) throw invalid;
    if (user.status === 'SUSPENDED') throw unauthorized('This account is suspended');

    await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

    res.json({ token: signToken(user), user: publicUser(user) });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncRoute(async (req, res) => {
    const subscription = await prisma.subscription.findFirst({
      where: { userId: req.user.id, status: { in: ['TRIALING', 'ACTIVE', 'PAST_DUE'] } },
      include: { plan: true, license: true },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ user: req.user, subscription });
  }),
);

authRouter.patch(
  '/me',
  requireAuth,
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(2).max(120).optional(),
        company: z.string().trim().max(160).optional().or(z.literal('')),
        phone: z.string().trim().max(32).optional().or(z.literal('')),
      })
      .parse(req.body);

    const user = await prisma.user.update({
      where: { id: req.user.id },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.company !== undefined ? { company: input.company || null } : {}),
        ...(input.phone !== undefined ? { phone: input.phone || null } : {}),
      },
    });
    res.json({ user: publicUser(user) });
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8, 'Use at least 8 characters').max(200),
      })
      .parse(req.body);

    const user = await prisma.user.findUnique({ where: { id: req.user.id } });
    const ok = await argon2.verify(user.passwordHash, input.currentPassword).catch(() => false);
    if (!ok) throw badRequest('Your current password is incorrect');

    await prisma.user.update({
      where: { id: user.id },
      data: { passwordHash: await argon2.hash(input.newPassword) },
    });

    res.json({ ok: true });
  }),
);
