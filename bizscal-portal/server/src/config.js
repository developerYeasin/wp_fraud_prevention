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
