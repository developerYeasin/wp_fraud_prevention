/** Thrown anywhere in a route; the error middleware turns it into a JSON body. */
export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (msg, details) => new ApiError(400, msg, details);
export const unauthorized = (msg = 'Not authenticated') => new ApiError(401, msg);
export const forbidden = (msg = 'Not allowed') => new ApiError(403, msg);
export const notFound = (msg = 'Not found') => new ApiError(404, msg);
export const conflict = (msg) => new ApiError(409, msg);

/** Wrap an async handler so rejected promises reach the error middleware. */
export const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/** Normalise a Bangladeshi phone number to 01XXXXXXXXX. */
export function normalizePhone(input) {
  let digits = String(input || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('00880')) digits = digits.slice(5);
  else if (digits.startsWith('880')) digits = digits.slice(3);
  if (digits.length === 10 && digits.startsWith('1')) digits = `0${digits}`;
  return digits.slice(-15);
}

/** Reduce a site URL to a comparable host: no scheme, no www, no trailing slash. */
export function normalizeDomain(input) {
  let value = String(input || '').trim().toLowerCase();
  if (!value) return '';
  value = value.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  value = value.replace(/^www\./, '');
  return value.split(':')[0];
}

export function clientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length) return forwarded.split(',')[0].trim();
  return req.ip || req.socket?.remoteAddress || '';
}

export function addDays(date, days) {
  const out = new Date(date);
  out.setUTCDate(out.getUTCDate() + Number(days || 0));
  return out;
}
