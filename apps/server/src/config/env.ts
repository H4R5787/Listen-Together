import { randomBytes } from 'node:crypto';
import dotenv from 'dotenv';
import { resolve } from 'node:path';
import { z } from 'zod';

// Load workspace root .env if present, then local .env
dotenv.config({ path: resolve(process.cwd(), '../../.env') });
dotenv.config();

const emptyToUndefined = (val: unknown) =>
  typeof val === 'string' && val.trim() === '' ? undefined : val;

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  ADMIN_USERNAME: z.string().optional().default(''),
  ADMIN_EMAIL: z.string().optional().default(''),
  ADMIN_PASSCODE: z.string().optional().default(''),
  FIREBASE_PROJECT_ID: z.preprocess(
    emptyToUndefined,
    z.string().trim().min(1).optional().default('listen-together-c5bd6'),
  ),
  CLIENT_ORIGIN: z.string().default('http://localhost:3000'),
  PUBLIC_APP_URL: z.string().default('http://localhost:3000'),
  SESSION_SECRET: z.preprocess(emptyToUndefined, z.string().min(16).optional()),
  COOKIE_SECURE: z
    .string()
    .optional()
    .transform((v) => v === 'true'),
  DATABASE_URL: z.preprocess(emptyToUndefined, z.string().min(1).optional()),
  REDIS_URL: z.preprocess(emptyToUndefined, z.string().optional()),
  YOUTUBE_API_KEY: z.string().optional().default(''),
  YOUTUBE_SEARCH_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  YOUTUBE_REGION_CODE: z.string().max(2).optional().default(''),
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

let resolvedSessionSecret = data.SESSION_SECRET;
if (!resolvedSessionSecret) {
  if (data.NODE_ENV === 'production') {
    resolvedSessionSecret = randomBytes(32).toString('hex');
    console.warn(
      'SESSION_SECRET is not set in production; using an ephemeral random secret (sessions will reset on restart).',
    );
  } else {
    resolvedSessionSecret = 'dev-only-session-secret-change-in-prod';
  }
}

export const env = {
  ...data,
  SESSION_SECRET: resolvedSessionSecret,
  IS_PROD: data.NODE_ENV === 'production',
  IS_TEST: data.NODE_ENV === 'test',
  CORS_ORIGINS: data.CLIENT_ORIGIN.split(',').map((s) => s.trim()).filter(Boolean),
};
