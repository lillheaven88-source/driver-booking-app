export type Config = {
  nodeEnv: 'development' | 'test' | 'production';
  port: number;
  dbPath: string;
  googleClientId: string | null;
  adminEmails: string[];
  razorpayKeyId: string | null;
  razorpayKeySecret: string | null;
  razorpayWebhookSecret: string | null;
  docsDir: string;
  docsEncKeyHex: string;
  corsOrigins: string[];
};

const list = (v: string | undefined) =>
  (v ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** Dev-only shortcuts (dev login, mock payments): never in production, never with a real payment gateway. */
export const devToolsEnabled = (config: Config, paymentsMode: string) => config.nodeEnv !== 'production' && paymentsMode === 'mock';

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  // Fail closed: anything other than an explicit development/test value is production.
  const nodeEnv = env.NODE_ENV === 'development' || env.NODE_ENV === 'test' ? env.NODE_ENV : 'production';
  const docsEncKeyHex = env.DOCS_ENC_KEY ?? (nodeEnv === 'production' ? '' : '0'.repeat(64));
  if (!/^[0-9a-fA-F]{64}$/.test(docsEncKeyHex)) {
    throw new Error('DOCS_ENC_KEY must be 64 hex characters (32 bytes)');
  }
  return {
    nodeEnv,
    port: Number(env.PORT ?? 4000),
    dbPath: env.DB_PATH ?? './data/dilber.db',
    googleClientId: env.GOOGLE_CLIENT_ID || null,
    adminEmails: list(env.ADMIN_EMAILS).map((e) => e.toLowerCase()),
    razorpayKeyId: env.RAZORPAY_KEY_ID || null,
    razorpayKeySecret: env.RAZORPAY_KEY_SECRET || null,
    razorpayWebhookSecret: env.RAZORPAY_WEBHOOK_SECRET || null,
    docsDir: env.DOCS_DIR ?? './data/docs',
    docsEncKeyHex,
    corsOrigins: list(env.CORS_ORIGINS),
  };
}
