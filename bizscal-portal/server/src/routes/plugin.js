import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncRoute, clientIp, normalizeDomain, normalizePhone } from '../lib/http.js';
import { sha256 } from '../lib/crypto.js';
import { monthlyUsage, resolveLicense } from '../services/licensing.js';
import { courierCheck } from '../services/courier.js';

export const pluginRouter = Router();

pluginRouter.use(
  rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { ok: false, error: 'Too many requests, slow down' },
  }),
);

/** Every plugin call carries the key in a header or the body. */
function licenseKeyFrom(req) {
  return String(req.headers['x-license-key'] || req.body?.license_key || req.query.license_key || '').trim();
}

function domainFrom(req) {
  return normalizeDomain(req.headers['x-site-domain'] || req.body?.domain || req.body?.site_url || '');
}

/**
 * Resolve license + confirm this domain is one of its activated seats.
 * Attaches req.license / req.activation.
 */
const requireActivatedLicense = asyncRoute(async (req, res, next) => {
  const result = await resolveLicense(licenseKeyFrom(req));
  if (!result.ok) {
    return res.status(403).json({ ok: false, reason: result.reason, error: result.message });
  }

  const domain = domainFrom(req);
  if (!domain) {
    return res.status(400).json({ ok: false, reason: 'no_domain', error: 'Site domain missing from the request' });
  }

  const activation = result.license.activations.find((a) => a.domain === domain);
  if (!activation) {
    return res.status(403).json({
      ok: false,
      reason: 'not_activated',
      error: 'This domain is not activated for that license',
    });
  }

  req.license = result.license;
  req.activation = activation;
  next();
});

/* ---------------------------------------------------------------- activation */

pluginRouter.post(
  '/activate',
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        license_key: z.string().trim().min(8),
        site_url: z.string().trim().min(3),
        plugin_version: z.string().trim().max(20).optional(),
        wp_version: z.string().trim().max(20).optional(),
      })
      .parse(req.body);

    const result = await resolveLicense(input.license_key);
    if (!result.ok) {
      return res.status(403).json({ ok: false, reason: result.reason, error: result.message });
    }

    const domain = normalizeDomain(input.site_url);
    if (!domain) return res.status(400).json({ ok: false, error: 'Could not read a domain from site_url' });

    const license = result.license;
    const existing = await prisma.licenseActivation.findUnique({
      where: { licenseId_domain: { licenseId: license.id, domain } },
    });

    // Re-activating a released seat should not count against the limit twice.
    if (!existing || existing.status === 'DEACTIVATED') {
      const activeCount = license.activations.filter((a) => a.domain !== domain).length;
      if (activeCount >= license.maxDomains) {
        return res.status(409).json({
          ok: false,
          reason: 'domain_limit',
          error: `This license covers ${license.maxDomains} site(s). Release one from your dashboard first.`,
        });
      }
    }

    const activation = await prisma.licenseActivation.upsert({
      where: { licenseId_domain: { licenseId: license.id, domain } },
      create: {
        licenseId: license.id,
        domain,
        siteUrl: input.site_url,
        ip: clientIp(req),
        pluginVersion: input.plugin_version || null,
        wpVersion: input.wp_version || null,
      },
      update: {
        status: 'ACTIVE',
        siteUrl: input.site_url,
        ip: clientIp(req),
        pluginVersion: input.plugin_version || null,
        wpVersion: input.wp_version || null,
        lastSeenAt: new Date(),
      },
    });

    const plan = license.subscription?.plan;
    res.json({
      ok: true,
      activation_id: activation.id,
      license: {
        status: license.status,
        expires_at: license.expiresAt,
        max_domains: license.maxDomains,
        domains_used: await prisma.licenseActivation.count({
          where: { licenseId: license.id, status: 'ACTIVE' },
        }),
      },
      plan: plan
        ? {
            name: plan.name,
            slug: plan.slug,
            monthly_lookups: plan.monthlyLookups,
            features: Array.isArray(plan.features) ? plan.features : [],
          }
        : null,
      subscription: license.subscription
        ? { status: license.subscription.status, current_period_end: license.subscription.currentPeriodEnd }
        : null,
    });
  }),
);

pluginRouter.post(
  '/deactivate',
  asyncRoute(async (req, res) => {
    const result = await resolveLicense(licenseKeyFrom(req));
    if (!result.ok && result.reason === 'invalid') {
      return res.status(403).json({ ok: false, error: result.message });
    }
    const domain = domainFrom(req);
    const license = result.license;
    if (!license || !domain) return res.json({ ok: true });

    await prisma.licenseActivation
      .update({
        where: { licenseId_domain: { licenseId: license.id, domain } },
        data: { status: 'DEACTIVATED' },
      })
      .catch(() => {});

    res.json({ ok: true });
  }),
);

/** Heartbeat — the plugin calls this daily to learn if anything changed. */
pluginRouter.post(
  '/validate',
  requireActivatedLicense,
  asyncRoute(async (req, res) => {
    await prisma.licenseActivation.update({
      where: { id: req.activation.id },
      data: {
        lastSeenAt: new Date(),
        ...(req.body?.plugin_version ? { pluginVersion: String(req.body.plugin_version).slice(0, 20) } : {}),
      },
    });

    const license = req.license;
    const plan = license.subscription?.plan;
    const used = await monthlyUsage(license.id);

    res.json({
      ok: true,
      license: { status: license.status, expires_at: license.expiresAt },
      subscription: license.subscription
        ? { status: license.subscription.status, current_period_end: license.subscription.currentPeriodEnd }
        : null,
      plan: plan ? { name: plan.name, slug: plan.slug, monthly_lookups: plan.monthlyLookups } : null,
      usage: { used, limit: plan?.monthlyLookups ?? 0 },
    });
  }),
);

/* -------------------------------------------------------------------- proxy */

/**
 * Metered courier lookup. The client never sees the bdcourier key — that is
 * the whole point of routing it through here.
 */
pluginRouter.post(
  '/courier-check',
  requireActivatedLicense,
  asyncRoute(async (req, res) => {
    const input = z
      .object({ phone: z.string().trim().min(6), force: z.boolean().optional() })
      .parse(req.body);

    const license = req.license;
    const plan = license.subscription?.plan;
    const limit = plan?.monthlyLookups ?? 0;

    if (limit > 0) {
      const used = await monthlyUsage(license.id);
      if (used >= limit) {
        await prisma.usageLog.create({
          data: {
            licenseId: license.id,
            userId: license.userId,
            endpoint: 'courier-check',
            status: 'quota_exceeded',
          },
        });
        return res.status(429).json({
          ok: false,
          reason: 'quota_exceeded',
          error: `You have used all ${limit} lookups for this month. Upgrade your plan for more.`,
          usage: { used, limit },
        });
      }
    }

    const phone = normalizePhone(input.phone);

    try {
      const result = await courierCheck(phone, { force: Boolean(input.force) });

      await prisma.usageLog.create({
        data: {
          licenseId: license.id,
          userId: license.userId,
          endpoint: 'courier-check',
          subject: sha256(phone),
          status: 'ok',
          cached: Boolean(result.cached),
          meta: { domain: req.activation.domain, total: result.total, rate: result.rate },
        },
      });

      const used = await monthlyUsage(license.id);
      res.json({ ok: true, result, usage: { used, limit } });
    } catch (err) {
      await prisma.usageLog
        .create({
          data: {
            licenseId: license.id,
            userId: license.userId,
            endpoint: 'courier-check',
            status: 'error',
            meta: { error: String(err.message).slice(0, 300) },
          },
        })
        .catch(() => {});
      throw err;
    }
  }),
);

/**
 * Meta Conversions API relay. The merchant's own pixel credentials come with
 * the request — we forward and record, we do not store their token.
 */
pluginRouter.post(
  '/capi/purchase',
  requireActivatedLicense,
  asyncRoute(async (req, res) => {
    const input = z
      .object({
        pixel_id: z.string().trim().min(5),
        access_token: z.string().trim().min(10),
        payload: z.record(z.any()),
        test_event_code: z.string().trim().max(60).optional(),
      })
      .parse(req.body);

    const body = { ...input.payload, access_token: input.access_token };
    if (input.test_event_code) body.test_event_code = input.test_event_code;

    const response = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(input.pixel_id)}/events`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    );
    const text = await response.text();

    await prisma.usageLog
      .create({
        data: {
          licenseId: req.license.id,
          userId: req.license.userId,
          endpoint: 'capi-purchase',
          status: response.ok ? 'ok' : 'error',
          meta: { domain: req.activation.domain, code: response.status },
        },
      })
      .catch(() => {});

    res.status(response.ok ? 200 : 502).json({
      ok: response.ok,
      status: response.status,
      response: text.slice(0, 1000),
    });
  }),
);
