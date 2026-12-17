import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Redis } from 'ioredis';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { checkDatabaseHealth, isUsingPostgres } from './db/prisma.js';
import { checkRedisHealth } from './db/redis.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { adminRouter } from './modules/admin/admin.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { musicRouter } from './modules/music/music.routes.js';
import { playlistRouter } from './modules/playlists/playlist.routes.js';
import { roomRouter } from './modules/rooms/room.routes.js';
import { stickersRouter } from './modules/stickers/stickers.routes.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WEB_DIST_DIR = resolve(__dirname, '../../web/dist');

export function createApp(redisCmd?: Redis): express.Express {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin-allow-popups' },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: process.env.CLIENT_ORIGIN ? env.CORS_ORIGINS : true,
      credentials: true,
    }),
  );

  app.use(express.json({ limit: '64kb' }));
  app.use(cookieParser());

  if (!env.IS_TEST) {
    app.use(
      pinoHttp({
        logger,
        autoLogging: {
          ignore: (req) => req.url === '/api/health',
        },
      }),
    );
  }

  app.use('/api', apiRateLimiter);

  app.get('/api/health', async (_req, res) => {
    const [dbOk, redisOk] = await Promise.all([
      checkDatabaseHealth(),
      redisCmd ? checkRedisHealth(redisCmd) : Promise.resolve(true),
    ]);

    const healthy = dbOk && redisOk;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? 'ok' : 'degraded',
      services: {
        postgres: isUsingPostgres() ? (dbOk ? 'up' : 'down') : 'in-memory',
        redis: redisCmd ? (redisOk ? 'up' : 'down') : 'in-memory',
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/admin', adminRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/rooms', roomRouter);
  app.use('/api/music', musicRouter);
  app.use('/api/playlists', playlistRouter);
  app.use('/api/stickers', stickersRouter);

  app.use('/api/*', notFoundHandler);

  if (existsSync(WEB_DIST_DIR)) {
    app.use(express.static(WEB_DIST_DIR));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
        next();
        return;
      }
      res.sendFile(resolve(WEB_DIST_DIR, 'index.html'));
    });
  } else {
    app.use(notFoundHandler);
  }

  app.use(errorHandler);

  return app;
}
