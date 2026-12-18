import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { probeUrlTcp } from '../utils/tcpProbe.js';

export interface RedisClients {
  cmd: Redis;
  pub: Redis;
  sub: Redis;
}

let clients: RedisClients | null = null;

export function createRedisClient(name: string): Redis {
  const client = new Redis(env.REDIS_URL ?? 'redis://localhost:6379', {
    family: 0,
    maxRetriesPerRequest: 1,
    connectTimeout: 3000,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy() {
      return null;
    },
  });

  client.on('error', (err) => {
    // Only log runtime errors once connected; startup probe failures are handled gracefully in getRedisClients.
    if (clients) {
      logger.warn({ message: err.message, redisClient: name }, 'Redis connection notice');
    }
  });

  return client;
}

export async function getRedisClients(): Promise<RedisClients | null> {
  if (!env.REDIS_URL) {
    return null;
  }

  if (!clients) {
    const reachable = await probeUrlTcp(env.REDIS_URL, 6379, 2000);
    if (!reachable) {
      logger.info('[AI Studio] Redis server not reachable — using in-memory state');
      return null;
    }

    const cmd = createRedisClient('cmd');
    const pub = createRedisClient('pub');
    const sub = createRedisClient('sub');
    try {
      await Promise.all([cmd.connect(), pub.connect(), sub.connect()]);
      clients = { cmd, pub, sub };
      logger.info('Connected to Redis (cmd, pub, sub)');
    } catch (err) {
      logger.info(
        { reason: err instanceof Error ? err.message : 'unavailable' },
        '[AI Studio] Redis unavailable — using in-memory state',
      );
      cmd.disconnect();
      pub.disconnect();
      sub.disconnect();
      return null;
    }
  }
  return clients;
}

export async function closeRedisClients(): Promise<void> {
  if (!clients) return;
  const { cmd, pub, sub } = clients;
  clients = null;
  await Promise.allSettled([cmd.quit(), pub.quit(), sub.quit()]);
}

export async function checkRedisHealth(redis: Redis): Promise<boolean> {
  try {
    const res = await redis.ping();
    return res === 'PONG';
  } catch {
    return false;
  }
}
