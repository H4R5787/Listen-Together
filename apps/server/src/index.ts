import { createServer } from 'node:http';
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { prisma } from './db/prisma.js';
import { closeRedisClients, getRedisClients } from './db/redis.js';
import { musicService } from './modules/music/music.service.js';
import { RedisPlaybackStateStore } from './modules/sync/playbackState.store.js';
import { syncService } from './modules/sync/sync.service.js';
import { trackTimerService } from './modules/sync/trackTimer.service.js';
import { createSocketServer } from './socket/socketServer.js';

async function bootstrap(): Promise<void> {
  await prisma.$connect();
  logger.info('Connected to PostgreSQL');

  const redis = await getRedisClients();
  musicService.setRedis(redis.cmd);
  syncService.setStore(new RedisPlaybackStateStore(redis.cmd));

  const app = createApp(redis.cmd);
  const httpServer = createServer(app);
  const io = createSocketServer(httpServer, { pub: redis.pub, sub: redis.sub });

  httpServer.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Listen Together server listening');
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down gracefully');
    trackTimerService.clearAll();
    io.close();
    httpServer.close(async () => {
      await closeRedisClients();
      await prisma.$disconnect();
      process.exit(0);
    });

    setTimeout(() => {
      logger.warn('Forced shutdown after timeout');
      process.exit(1);
    }, 8000).unref();
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start server');
  process.exit(1);
});
