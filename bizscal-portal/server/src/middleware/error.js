import { ZodError } from 'zod';
import { ApiError } from '../lib/http.js';
import { isProd } from '../config.js';

export function notFoundHandler(req, res) {
  res.status(404).json({ error: `No route for ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars -- Express needs the 4-arg signature.
export function errorHandler(err, req, res, next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      error: 'Validation failed',
      details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }

  if (err instanceof ApiError) {
    return res.status(err.status).json({ error: err.message, details: err.details });
  }

  // Prisma unique-constraint violations read badly raw; translate the common one.
  if (err?.code === 'P2002') {
    const field = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : 'value';
    return res.status(409).json({ error: `That ${field} is already taken` });
  }

  console.error('[unhandled]', err);
  res.status(500).json({
    error: 'Something went wrong on our side',
    ...(isProd ? {} : { detail: err?.message }),
  });
}
