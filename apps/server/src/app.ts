import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { Redis } from 'ioredis';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { checkDatabaseHealth } from './db/prisma.js';
import { checkRedisHealth } from './db/redis.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { apiRateLimiter } from './middleware/rateLimit.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { musicRouter } from './modules/music/music.routes.js';
import { roomRouter } from './modules/rooms/room.routes.js';

export function createApp(redisCmd?: Redis): express.Express {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    }),
  );

  app.use(
    cors({
      origin: env.CORS_ORIGINS,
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
        postgres: dbOk ? 'up' : 'down',
        redis: redisCmd ? (redisOk ? 'up' : 'down') : 'in-memory',
      },
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/rooms', roomRouter);
  app.use('/api/music', musicRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
