import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';

import { assertSecureConfig, config, corsOrigins, isProd } from './config.js';
import { prisma } from './lib/prisma.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { authRouter } from './routes/auth.js';
import { plansRouter } from './routes/plans.js';
import { accountRouter } from './routes/account.js';
import { adminRouter } from './routes/admin.js';
import { pluginRouter } from './routes/plugin.js';
import { webhookRouter } from './routes/webhooks.js';
import { expireOverdue } from './services/licensing.js';

// Fails fast in production if the deployment still holds published secrets.
assertSecureConfig();

const app = express();

app.set('trust proxy', 1);
app.use(helmet({ crossOriginResourcePolicy: false }));
const allowedOrigins = corsOrigins();
app.use(
  cors({
    origin(origin, cb) {
      // Same-origin and server-to-server calls carry no Origin header.
      if (!origin) return cb(null, true);
      if (allowedOrigins && allowedOrigins.includes(origin.replace(/\/+$/, ''))) return cb(null, true);
      // Never reflect an unknown origin in production.
      if (!isProd && !allowedOrigins) return cb(null, true);
      return cb(null, false);
    },
    credentials: true,
  }),
);
app.use(morgan(isProd ? 'combined' : 'dev'));

// Stripe signature verification needs the untouched body, so it is mounted
// before the JSON parser.
app.post('/api/payments/stripe/webhook', express.raw({ type: 'application/json' }), (req, res, next) => {
  webhookRouter.handle(
    Object.assign(req, { url: '/payments/stripe/webhook', originalUrl: '/payments/stripe/webhook' }),
    res,
    next,
  );
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true }));

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true, env: config.env, time: new Date().toISOString() });
  } catch (err) {
    res.status(503).json({ ok: false, error: err.message });
  }
});

// Brute-force guard on the credential endpoints only.
app.use(
  '/api/auth',
  rateLimit({ windowMs: 15 * 60_000, limit: 40, standardHeaders: true, legacyHeaders: false }),
);

app.use('/api/auth', authRouter);
app.use('/api/plans', plansRouter);
app.use('/api/account', accountRouter);
app.use('/api/admin', adminRouter);
app.use('/api/v1/plugin', pluginRouter);
app.use('/api', webhookRouter);

app.use(notFoundHandler);
app.use(errorHandler);

const server = app.listen(config.port, () => {
  console.log(`Bizscal portal API listening on http://localhost:${config.port} (${config.env})`);
  console.log(`CORS origins: ${allowedOrigins ? allowedOrigins.join(', ') : '(open — development only)'}`);
});

// Expire lapsed subscriptions hourly, and once at boot.
const EXPIRY_INTERVAL_MS = 60 * 60 * 1000;
expireOverdue().catch((err) => console.error('[expire]', err.message));
const expiryTimer = setInterval(() => {
  expireOverdue()
    .then((r) => {
      if (r.subscriptions || r.licenses) console.log('[expire]', r);
    })
    .catch((err) => console.error('[expire]', err.message));
}, EXPIRY_INTERVAL_MS);

async function shutdown(signal) {
  console.log(`\n${signal} received, shutting down…`);
  clearInterval(expiryTimer);
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

export { app };
