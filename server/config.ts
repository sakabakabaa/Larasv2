import crypto from 'crypto';

export const ADMIN_BOOTSTRAP_MIN_PASSWORD_LEN = 12;

export interface ServerConfig {
  nodeEnv: string;
  isProduction: boolean;
  databaseUrl: string | null;
  supabaseUrl: string | null;
  supabaseServiceRoleKey: string | null;
  supabaseStorageBucket: string;
  seedDbEnabled: boolean;
  devSigningSecret: string;
  trustedProxyCount: number;
  appBaseUrl: string | null;
  aiKeyEncryptionSecret: string | null;
  adminBootstrapEmail: string | null;
  adminBootstrapPassword: string | null;
  impersonationEnabled: boolean;
}

const ephemeralSigningSecret = crypto.randomBytes(32).toString('hex');

export function isImpersonationEnabled(): boolean {
  const raw = process.env.IMPERSONATION_ENABLED?.trim().toLowerCase();
  return raw !== 'false' && raw !== '0';
}

export function parseTrustedProxyCount(raw: string | undefined, fallback = 1): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10) return fallback;
  return parsed;
}

export function getServerConfig(): ServerConfig {
  const nodeEnv = process.env.NODE_ENV || 'development';
  const isProduction = nodeEnv === 'production';
  const databaseUrl = process.env.DATABASE_URL?.trim() || null;
  const supabaseUrl = process.env.SUPABASE_URL?.trim() || null;
  const supabaseServiceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || null;
  const supabaseStorageBucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'larasv2-files';
  const seedDbEnabled = process.env.SEED_DB === 'true';
  const trustedProxyCount = parseTrustedProxyCount(process.env.TRUSTED_PROXY_COUNT, 1);
  const appBaseUrl = process.env.APP_BASE_URL?.trim() || null;
  const aiKeyEncryptionSecret = process.env.AI_KEY_ENCRYPTION_SECRET?.trim() || null;
  const adminBootstrapEmail = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase() || null;
  const rawAdminBootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD;
  const adminBootstrapPassword =
    rawAdminBootstrapPassword && rawAdminBootstrapPassword.trim().length > 0
      ? rawAdminBootstrapPassword
      : null;

  return {
    nodeEnv,
    isProduction,
    databaseUrl,
    supabaseUrl,
    supabaseServiceRoleKey,
    supabaseStorageBucket,
    seedDbEnabled,
    devSigningSecret: process.env.STORAGE_SIGNING_SECRET?.trim() || ephemeralSigningSecret,
    trustedProxyCount,
    appBaseUrl,
    aiKeyEncryptionSecret,
    adminBootstrapEmail,
    adminBootstrapPassword,
    impersonationEnabled: isImpersonationEnabled(),
  };
}

/**
 * Startup validation: fails fast in production if DATABASE_URL or Supabase Storage
 * server-side credentials are missing, or if ADMIN_BOOTSTRAP_PASSWORD is set but weak.
 */
export function assertStartupConfig(): ServerConfig {
  const cfg = getServerConfig();
  if (
    cfg.adminBootstrapPassword !== null &&
    cfg.adminBootstrapPassword.length < ADMIN_BOOTSTRAP_MIN_PASSWORD_LEN
  ) {
    throw new Error(
      `Startup aborted: ADMIN_BOOTSTRAP_PASSWORD must be at least ${ADMIN_BOOTSTRAP_MIN_PASSWORD_LEN} characters.`
    );
  }
  if (cfg.isProduction) {
    const missing: string[] = [];
    if (!cfg.databaseUrl) missing.push('DATABASE_URL');
    if (!cfg.supabaseUrl) missing.push('SUPABASE_URL');
    if (!cfg.supabaseServiceRoleKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
    if (!cfg.supabaseStorageBucket) missing.push('SUPABASE_STORAGE_BUCKET');
    if (!cfg.aiKeyEncryptionSecret) missing.push('AI_KEY_ENCRYPTION_SECRET');
    if (!process.env.SUPPORT_HASH_KEY?.trim()) missing.push('SUPPORT_HASH_KEY');
    if (!process.env.SESSION_SECRET?.trim()) missing.push('SESSION_SECRET');
    if (!process.env.RESEARCH_EXPORT_KEY?.trim()) missing.push('RESEARCH_EXPORT_KEY');

    if (missing.length > 0) {
      throw new Error(
        `Startup aborted: missing required production environment variable(s): ${missing.join(', ')}`
      );
    }
  }
  return cfg;
}
