import type { Server as HttpServer } from 'node:http';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@listen-together/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { SESSION_COOKIE_NAME, verifyGuestToken } from '../middleware/auth.js';
import { authService } from '../modules/auth/auth.service.js';
import { syncService } from '../modules/sync/sync.service.js';
import { trackTimerService } from '../modules/sync/trackTimer.service.js';
import { registerChatHandlers } from './handlers/chat.handler.js';
import { registerPlaybackHandlers } from './handlers/playback.handler.js';
import { registerQueueHandlers } from './handlers/queue.handler.js';
import { registerRoomHandlers } from './handlers/room.handler.js';
import { registerSyncHandlers } from './handlers/sync.handler.js';
import type { SocketData, TypedSocket } from './helpers.js';
import { setIO, type TypedSocketServer } from './socketRef.js';

function parseCookieHeader(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const [rawKey, ...rest] = part.trim().split('=');
    if (rawKey === name) {
      return decodeURIComponent(rest.join('='));
    }
  }
  return null;
}

export function createSocketServer(
  httpServer: HttpServer,
  redisPubSub?: { pub: Redis; sub: Redis },
): TypedSocketServer {
  const io = new Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>(
    httpServer,
    {
      cors: {
        origin: env.CORS_ORIGINS.length > 0 ? env.CORS_ORIGINS : true,
        credentials: true,
      },
      pingInterval: 10_000,
      pingTimeout: 8_000,
    },
  );

  if (redisPubSub) {
    io.adapter(createAdapter(redisPubSub.pub, redisPubSub.sub));
  }

  setIO(io);

  // Wire server-side end-of-track timer handler so rooms advance deterministically even if clients idle.
  trackTimerService.setHandler(async (roomId, trackId, stateVersion) => {
    const { advanced, result } = await syncService.handleTrackEnded(roomId, trackId, stateVersion);
    if (advanced && result) {
      io.to(roomId).emit('queue:updated', {
        roomId,
        queue: result.queue,
        playedTracks: result.playedTracks,
      });
      io.to(roomId).emit('playback:trackChanged', {
        roomId,
        previousTrackId: result.previousTrackId,
        currentTrack: result.currentTrack,
        playback: result.playback,
        voteSkip: result.voteSkip,
      });
      io.to(roomId).emit('playback:state', result.playback);
    }
  });

  io.use((socket, next) => {
    const authToken =
      typeof socket.handshake.auth?.token === 'string' ? socket.handshake.auth.token : null;
    const cookieToken = parseCookieHeader(socket.handshake.headers.cookie, SESSION_COOKIE_NAME);
    const token = authToken || cookieToken;

    if (!token) {
      next(new Error('UNAUTHORIZED'));
      return;
    }

    const user = verifyGuestToken(token);
    if (!user) {
      next(new Error('UNAUTHORIZED'));
      return;
    }

    socket.data.user = user;
    socket.data.joinedRooms = new Set();
    socket.data.eventTimestamps = [];
    void authService
      .ensureUserFromToken(user)
      .catch(() => undefined)
      .finally(() => next());
  });

  io.on('connection', (socket: TypedSocket) => {
    logger.debug({ socketId: socket.id, userId: socket.data.user.sub }, 'Socket connected');
    registerRoomHandlers(io, socket);
    registerPlaybackHandlers(io, socket);
    registerQueueHandlers(io, socket);
    registerChatHandlers(io, socket);
    registerSyncHandlers(socket);
  });

  return io;
}
