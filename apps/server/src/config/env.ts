import { randomBytes } from 'node:crypto';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { z } from 'zod';
import {
  normalizeOptionalEnvString,
  resolveCookieSecure,
  resolvePublicAppUrl,
} from './deployment.js';

// Load workspace root .env if present, then local .env
dotenv.config({ path: resolve(process.cwd(), '../../.env') });
dotenv.config();

const optionalNonEmptyString = z.preprocess(
  normalizeOptionalEnvString,
  z.string().min(1).optional(),
);

const optionalSessionSecret = z.preprocess(
  normalizeOptionalEnvString,
  z.string().min(16).optional(),
);

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  ADMIN_USERNAME: z.string().optional().default(''),
  ADMIN_EMAIL: z.string().optional().default(''),
  ADMIN_PASSCODE: z.string().optional().default(''),
  FIREBASE_PROJECT_ID: z.preprocess(
    normalizeOptionalEnvString,
    z.string().min(1).optional().default('listen-together-c5bd6'),
  ),
  CLIENT_ORIGIN: z.string().optional().default(''),
  PUBLIC_APP_URL: optionalNonEmptyString,
  RAILWAY_PUBLIC_DOMAIN: optionalNonEmptyString,
  RAILWAY_VOLUME_MOUNT_PATH: optionalNonEmptyString,
  DATA_DIR: optionalNonEmptyString,
  SESSION_SECRET: optionalSessionSecret,
  COOKIE_SECURE: optionalNonEmptyString,
  DATABASE_URL: optionalNonEmptyString,
  REDIS_URL: optionalNonEmptyString,
  YOUTUBE_API_KEY: z.string().optional().default(''),
  YOUTUBE_SEARCH_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  YOUTUBE_REGION_CODE: z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() : v),
    z.string().max(2).optional().default(''),
  ),
  GIPHY_API_KEY: z.string().optional().default(''),
  SYNC_DRIFT_TOLERANCE_MS: z.coerce.number().int().positive().default(200),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(60_000),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().positive().default(120),
  MUSIC_SEARCH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(60),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const data = parsed.data;

const resolvedSessionSecret = data.SESSION_SECRET ?? randomBytes(32).toString('hex');
if (data.NODE_ENV === 'production' && !data.SESSION_SECRET) {
  console.warn(
    '[Listen Together] SESSION_SECRET is not set — using an ephemeral signing key for this instance. Set SESSION_SECRET in your environment variables to keep sessions valid across restarts.',
  );
}

const resolvedPublicAppUrl = resolvePublicAppUrl({
  publicAppUrl: data.PUBLIC_APP_URL,
  railwayPublicDomain: data.RAILWAY_PUBLIC_DOMAIN,
});

const resolvedCookieSecure = resolveCookieSecure({
  cookieSecure: data.COOKIE_SECURE,
  publicAppUrl: resolvedPublicAppUrl,
  railwayPublicDomain: data.RAILWAY_PUBLIC_DOMAIN,
});

export const env = {
  ...data,
  PUBLIC_APP_URL: resolvedPublicAppUrl,
  COOKIE_SECURE: resolvedCookieSecure,
  SESSION_SECRET: resolvedSessionSecret,
  IS_PROD: data.NODE_ENV === 'production',
  IS_TEST: data.NODE_ENV === 'test',
  CORS_ORIGINS: data.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
};
