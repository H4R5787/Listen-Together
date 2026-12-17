import type { Socket } from 'socket.io';
import type { z } from 'zod';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketAck,
  SocketErrorPayload,
} from '@listen-together/shared';
import { logger } from '../config/logger.js';
import type { AuthTokenPayload } from '../middleware/auth.js';
import { AppError } from '../utils/errors.js';

export interface SocketData {
  user: AuthTokenPayload;
  joinedRooms: Set<string>;
  eventTimestamps: number[];
}

export type TypedSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

export function toSocketError(err: unknown): SocketErrorPayload {
  if (err instanceof AppError) {
    return { code: err.code, message: err.message };
  }
  logger.error({ err }, 'Unhandled socket handler error');
  return { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' };
}

export function respondErr<T>(
  socket: TypedSocket,
  ack: ((res: SocketAck<T>) => void) | undefined,
  err: unknown,
): void {
  const payload = toSocketError(err);
  if (ack) {
    ack({ ok: false, error: payload });
  } else {
    socket.emit('error', payload);
  }
}

export function respondOk<T>(
  ack: ((res: SocketAck<T>) => void) | undefined,
  data: T,
): void {
  if (ack) {
    ack({ ok: true, data });
  }
}

export function parsePayload<S extends z.ZodTypeAny>(schema: S, raw: unknown): z.output<S> {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(400, 'INVALID_INPUT', 'Invalid socket event payload', parsed.error.flatten());
  }
  return parsed.data;
}

export function checkSocketRateLimit(socket: TypedSocket, maxPerWindow = 40, windowMs = 10_000): void {
  const now = Date.now();
  const cutoff = now - windowMs;
  const recent = socket.data.eventTimestamps.filter((ts) => ts > cutoff);
  if (recent.length >= maxPerWindow) {
    throw new AppError(429, 'RATE_LIMITED', 'Too many real-time actions — please slow down');
  }
  recent.push(now);
  socket.data.eventTimestamps = recent;
}
