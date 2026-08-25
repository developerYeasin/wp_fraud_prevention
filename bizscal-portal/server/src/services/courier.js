import { config } from '../config.js';
import { prisma } from '../lib/prisma.js';
import { decrypt } from '../lib/crypto.js';
import { ApiError, normalizePhone } from '../lib/http.js';

/**
 * The admin-managed key wins; the .env value is the bootstrap fallback so the
 * proxy works before anyone opens the dashboard.
 */
export async function activeCourierKey() {
  const row = await prisma.apiKey.findFirst({
    where: { provider: 'BDCOURIER', isActive: true },
    orderBy: { createdAt: 'desc' },
  });
  if (row) {
    try {
      return { secret: decrypt(row.secretEnc), id: row.id };
    } catch {
      // A key encrypted under a rotated ENCRYPTION_KEY can no longer be read.
      console.error('[courier] stored key could not be decrypted, falling back to env');
    }
  }
  return config.bdcourier.key ? { secret: config.bdcourier.key, id: null } : null;
}

/** Shape the bdcourier response into the compact form the plugin consumes. */
export function extractSummary(data) {
  if (!data || typeof data !== 'object') return null;
  const courierData = data.courierData && typeof data.courierData === 'object' ? data.courierData : data;
  const summary = courierData.summary || data.summary;
  if (!summary) return null;

  const total = Number(summary.total_parcel || 0);
  const success = Number(summary.success_parcel || 0);
  const cancelled = Number(
    summary.cancelled_parcel !== undefined ? summary.cancelled_parcel : Math.max(0, total - success),
  );
  const ratio =
    summary.success_ratio !== undefined
      ? Number(summary.success_ratio)
      : total > 0
        ? (success / total) * 100
        : 0;

  const couriers = {};
  for (const [slug, row] of Object.entries(courierData)) {
    if (slug === 'summary' || !row || typeof row !== 'object' || row.total_parcel === undefined) continue;
    const cTotal = Number(row.total_parcel || 0);
    const cOk = Number(row.success_parcel || 0);
    couriers[slug] = {
      name: row.name || slug,
      logo: row.logo || '',
      total: cTotal,
      success: cOk,
      cancelled: Number(row.cancelled_parcel !== undefined ? row.cancelled_parcel : Math.max(0, cTotal - cOk)),
      rate: Number(row.success_ratio !== undefined ? row.success_ratio : cTotal > 0 ? (cOk / cTotal) * 100 : 0),
    };
  }

  return {
    total,
    success,
    cancelled,
    rate: Math.round(ratio * 100) / 100,
    couriers,
    reports: Array.isArray(data.reports) ? data.reports.length : 0,
  };
}

async function readCache(phone) {
  const row = await prisma.courierCache.findUnique({ where: { phone } });
  if (!row) return null;
  const ageHours = (Date.now() - row.fetchedAt.getTime()) / 36e5;
  if (ageHours > config.bdcourier.cacheHours) return null;
  return row.payload;
}

async function writeCache(phone, summary) {
  await prisma.courierCache.upsert({
    where: { phone },
    create: { phone, payload: summary },
    update: { payload: summary, fetchedAt: new Date() },
  });
}

/**
 * Look a phone number up, preferring the shared 24-hour cache.
 *
 * @returns {Promise<object>} summary plus a `cached` flag.
 */
export async function courierCheck(rawPhone, { force = false } = {}) {
  const phone = normalizePhone(rawPhone);
  if (!phone) throw new ApiError(400, 'A valid phone number is required');

  if (!force) {
    const cached = await readCache(phone);
    if (cached) return { ...cached, cached: true };
  }

  const key = await activeCourierKey();
  if (!key) throw new ApiError(503, 'No bdcourier API key is configured on the platform');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.bdcourier.timeoutMs);

  let response;
  try {
    response = await fetch(config.bdcourier.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key.secret}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ phone }),
      signal: controller.signal,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw new ApiError(504, 'bdcourier did not respond in time');
    throw new ApiError(502, `bdcourier request failed: ${err.message}`);
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new ApiError(response.status === 401 ? 502 : response.status, `bdcourier returned ${response.status}: ${body.slice(0, 200)}`);
  }

  const data = await response.json().catch(() => null);
  const summary = extractSummary(data);
  if (!summary) throw new ApiError(502, 'bdcourier returned an unexpected payload');

  await writeCache(phone, summary);
  if (key.id) {
    await prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  }

  return { ...summary, cached: false };
}
