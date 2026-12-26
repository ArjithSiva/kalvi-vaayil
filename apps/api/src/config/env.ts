import { z } from 'zod';

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),

    MONGODB_URI: z.string().min(1).default('mongodb://localhost:27017'),
    MONGODB_DB_NAME: z.string().min(1).default('kalvi_vaayil'),
    /** MongoDB server selection timeout in ms (default 20s for slower DNS/TLS handshakes). */
    MONGO_SERVER_SELECTION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(20000),
    /** IP family for MongoDB sockets (4 avoids slow IPv6 fallback stalls on some ISPs). */
    MONGO_IP_FAMILY: z.coerce
      .number()
      .int()
      .refine((v) => v === 4 || v === 6, 'MONGO_IP_FAMILY must be 4 or 6')
      .default(4),

    JWT_ACCESS_SECRET: z.string().min(32).default('dev-access-secret-change-me-32-chars-min'),
    JWT_REFRESH_SECRET: z.string().min(32).default('dev-refresh-secret-change-me-32-chars-min'),

    /** Optional dedicated secret for QR / certificate / gate-pass HMACs. Falls back to JWT_ACCESS_SECRET. */
    SIGNING_SECRET: z.string().min(32).optional().or(z.literal('')),

    /** Number of reverse-proxy hops to trust for client IP detection (Render = 1). */
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
    /** Run the outbox relay + job processor inside the API process (no separate worker needed). */
    INLINE_WORKER: z.enum(['true', 'false', '']).default(''),

    WEB_ORIGINS: z.string().default('http://localhost:5173'),
    VERIFY_BASE_URL: z.string().url().default('http://localhost:5173'),
    COOKIE_DOMAIN: z.string().optional(),

    ADMIN_EMAIL: z.string().email().optional().or(z.literal('')),
    ADMIN_PASSWORD: z.string().min(8).optional().or(z.literal('')),

    REDIS_URL: z.string().optional().or(z.literal('')),
    UPSTASH_REDIS_REST_URL: z.string().url().optional().or(z.literal('')),
    UPSTASH_REDIS_REST_TOKEN: z.string().optional().or(z.literal('')),
    GROQ_API_KEY: z.string().optional().or(z.literal('')),
    GEMINI_API_KEY: z.string().optional().or(z.literal('')),

    BHASHINI_USER_ID: z.string().optional().or(z.literal('')),
    BHASHINI_API_KEY: z.string().optional().or(z.literal('')),
    /** Optional ULCA pipeline ID override. When unset, pipelines are discovered dynamically online. */
    BHASHINI_PIPELINE_ID: z.string().optional().or(z.literal('')),

    STORAGE_DRIVER: z.enum(['cloudinary', 'r2', 'memory']).default('cloudinary'),
    CLOUDINARY_CLOUD_NAME: z.string().optional().or(z.literal('')),
    CLOUDINARY_API_KEY: z.string().optional().or(z.literal('')),
    CLOUDINARY_API_SECRET: z.string().optional().or(z.literal('')),
    /** Opt-in daily removal of unreferenced (orphaned) files. Must be "true" to enable the schedule. */
    STORAGE_AUTO_CLEANUP: z
      .enum(['true', 'false', ''])
      .default('false')
      .transform((v): 'true' | 'false' => (v === 'true' ? 'true' : 'false')),

    /** LiveKit Cloud / self-hosted server settings (optional; live classes fail closed when unset). */
    LIVEKIT_URL: z.string().optional().or(z.literal('')),
    LIVEKIT_API_KEY: z.string().optional().or(z.literal('')),
    LIVEKIT_API_SECRET: z.string().optional().or(z.literal('')),

    MAIL_PROVIDER: z.enum(['resend', 'brevo', '']).default(''),
    MAIL_API_KEY: z.string().optional().or(z.literal('')),
    MAIL_FROM: z.string().optional().or(z.literal('')),

    SENTRY_DSN: z.string().optional().or(z.literal('')),
  })
  .superRefine((val, ctx) => {
    if (val.NODE_ENV === 'production') {
      if (val.JWT_ACCESS_SECRET.includes('dev-access-secret')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'Default JWT_ACCESS_SECRET is forbidden in production',
        });
      }
      if (val.JWT_REFRESH_SECRET.includes('dev-refresh-secret')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message: 'Default JWT_REFRESH_SECRET is forbidden in production',
        });
      }
      if (val.JWT_ACCESS_SECRET === val.JWT_REFRESH_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message: 'JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET',
        });
      }
      const origins = val.WEB_ORIGINS.split(',')
        .map((o) => o.trim())
        .filter(Boolean);
      if (origins.length === 0 || origins.every((o) => o.includes('localhost'))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['WEB_ORIGINS'],
          message: 'WEB_ORIGINS must include your deployed web URL in production',
        });
      }
      if (val.VERIFY_BASE_URL.includes('localhost')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['VERIFY_BASE_URL'],
          message:
            'VERIFY_BASE_URL must be your public web URL in production (used in emails and certificate QR links)',
        });
      }
      if (val.MONGODB_URI.includes('localhost')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONGODB_URI'],
          message: 'Localhost MONGODB_URI is not allowed in production',
        });
      }
    }
  });

export type AppConfig = z.infer<typeof EnvSchema>;

/** True when LiveKit live-class endpoints have all required configuration. */
export function isLiveKitConfigured(config: AppConfig): boolean {
  return Boolean(
    config.LIVEKIT_URL?.trim() &&
    config.LIVEKIT_API_KEY?.trim() &&
    config.LIVEKIT_API_SECRET?.trim(),
  );
}

/** Secret used for HMAC signing of QR codes, certificate links and gate passes. */
export function getSigningSecret(config: AppConfig): string {
  return config.SIGNING_SECRET || config.JWT_ACCESS_SECRET;
}

/** True when the outbox/job worker should run inside the API process. */
export function shouldRunInlineWorker(config: AppConfig): boolean {
  if (config.INLINE_WORKER === 'true') return true;
  if (config.INLINE_WORKER === 'false') return false;
  return config.NODE_ENV === 'production';
}

/** Origins are compared exactly by browsers, so strip trailing slashes and blanks. */
export function parseOrigins(raw: string): string[] {
  return raw
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}
