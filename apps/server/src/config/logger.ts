import pino from 'pino';
import { env } from './env.js';

export const logger = pino({
  level: env.IS_TEST ? 'silent' : env.IS_PROD ? 'info' : 'debug',
  redact: {
    paths: ['req.headers.authorization', 'req.headers.cookie', 'YOUTUBE_API_KEY', 'SESSION_SECRET'],
    remove: true,
  },
  base: {
    service: 'listen-together-server',
    env: env.NODE_ENV,
  },
});
