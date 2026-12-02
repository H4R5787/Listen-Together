import { Redis } from 'ioredis';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';

export interface RedisClients {
  cmd: Redis;
  pub: Redis;
  sub: Redis;
}

let clients: RedisClients | null = null;

export function createRedisClient(name: string): Redis {
  const client = new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy(times) {
      return Math.min(times * 200, 3000);
    },
  });

  client.on('error', (err) => {
    logger.error({ err, redisClient: name }, 'Redis connection error');
  });

  return client;
}

export async function getRedisClients(): Promise<RedisClients> {
  if (!clients) {
    const cmd = createRedisClient('cmd');
    const pub = createRedisClient('pub');
    const sub = createRedisClient('sub');
    await Promise.all([cmd.connect(), pub.connect(), sub.connect()]);
    clients = { cmd, pub, sub };
    logger.info('Connected to Redis (cmd, pub, sub)');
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
