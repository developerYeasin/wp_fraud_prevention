import 'dotenv/config';

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4000),
  appUrl: process.env.APP_URL || 'http://localhost:4000',
  webUrl: process.env.WEB_URL || 'http://localhost:5173',

  jwtSecret: required('JWT_SECRET'),
  jwtExpiresIn: '7d',
  encryptionKey: required('ENCRYPTION_KEY'),

  admin: {
    email: process.env.ADMIN_EMAIL || 'admin@bizscal.com',
    password: process.env.ADMIN_PASSWORD || 'Admin@12345',
    name: process.env.ADMIN_NAME || 'Bizscal Admin',
  },

  bdcourier: {
    url: process.env.BDCOURIER_URL || 'https://bdcourier.com/api/courier-check',
    // Fallback key; the admin-managed ApiKey row takes precedence.
    key: process.env.FRAUD_API_KEY || '',
    cacheHours: 24,
    timeoutMs: 12000,
  },

  payments: {
    manual: {
      bkash: process.env.MANUAL_BKASH_NUMBER || '',
      nagad: process.env.MANUAL_NAGAD_NUMBER || '',
      bank: process.env.MANUAL_BANK_DETAILS || '',
    },
    sslcommerz: {
      storeId: process.env.SSLCOMMERZ_STORE_ID || '',
      storePassword: process.env.SSLCOMMERZ_STORE_PASSWORD || '',
      sandbox: String(process.env.SSLCOMMERZ_SANDBOX || 'true') === 'true',
    },
    stripe: {
      secretKey: process.env.STRIPE_SECRET_KEY || '',
      webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
    },
  },
};

export const isProd = config.env === 'production';

/* ------------------------------------------------------------- guardrails */

// Values that have ever shipped in an example file. Anyone can read them, so
// they must never protect a real deployment.
const KNOWN_PLACEHOLDERS = [
  'change_me_in_production_1f4a9c2e8b7d6053a1c4e9f28b7d6053',
  '8f3b1d7e9a2c4056b8d1f3a7c9e2b4d68f3b1d7e9a2c4056b8d1f3a7c9e2b4d6',
  'Admin@12345',
];

function weaknesses() {
  const found = [];

  if (KNOWN_PLACEHOLDERS.includes(config.jwtSecret)) {
    found.push('JWT_SECRET is a published placeholder — anyone can forge an admin token');
  } else if (config.jwtSecret.length < 32) {
    found.push('JWT_SECRET is shorter than 32 characters');
  }

  if (KNOWN_PLACEHOLDERS.includes(config.encryptionKey)) {
    found.push('ENCRYPTION_KEY is a published placeholder — stored API keys are readable by anyone');
  } else if (config.encryptionKey.length < 32) {
    found.push('ENCRYPTION_KEY is shorter than 32 characters');
  }

  if (KNOWN_PLACEHOLDERS.includes(config.admin.password)) {
    found.push('ADMIN_PASSWORD is still the documented default');
  }

  return found;
}

/**
 * Refuse to serve production traffic with public secrets, and make the same
 * problem loud (but non-fatal) in development.
 *
 * Called once at boot from index.js.
 */
export function assertSecureConfig() {
  const problems = weaknesses();
  if (problems.length === 0) return;

  const bullets = problems.map((p) => `  - ${p}`).join('\n');

  if (isProd) {
    console.error(
      `\nRefusing to start: this deployment is using public credentials.\n${bullets}\n\n` +
        'Generate replacements and restart:\n' +
        '  node -e "const c=require(\'node:crypto\');' +
        "console.log('JWT_SECRET='+c.randomBytes(32).toString('hex'));" +
        "console.log('ENCRYPTION_KEY='+c.randomBytes(32).toString('hex'))\"\n\n" +
        'Note: changing ENCRYPTION_KEY makes stored API keys unreadable — re-enter\n' +
        'them under Admin -> API keys afterwards.\n',
    );
    process.exit(1);
  }

  console.warn(`\n[config] Insecure values in use (fine locally, fatal in production):\n${bullets}\n`);
}

/**
 * Origins allowed to call the API from a browser.
 *
 * CORS_ORIGINS (comma separated) wins; otherwise WEB_URL. Wide-open reflection
 * is only used in development when nothing has been configured — forgetting
 * NODE_ENV should not silently expose the API to every website.
 */
export function corsOrigins() {
  const raw = (process.env.CORS_ORIGINS || '').trim();
  const list = (raw ? raw.split(',') : [config.webUrl])
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  return list.length ? list : null;
}
