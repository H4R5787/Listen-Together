import {
  queueAddPayloadSchema,
  queueRemovePayloadSchema,
  queueReorderPayloadSchema,
  queueVoteSkipPayloadSchema,
} from '@listen-together/shared';
import { queueService } from '../../modules/queue/queue.service.js';
import { syncService } from '../../modules/sync/sync.service.js';
import {
  checkSocketRateLimit,
  parsePayload,
  respondErr,
  respondOk,
  type TypedSocket,
} from '../helpers.js';
import type { TypedSocketServer } from '../socketRef.js';

export function registerQueueHandlers(io: TypedSocketServer, socket: TypedSocket): void {
  const userId = socket.data.user.sub;

  socket.on('queue:add', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket);
      const { roomId, track } = parsePayload(queueAddPayloadSchema, raw);
      const { queue, playedTracks, playback, advanced } = await syncService.addTrackAndMaybeStart(
        roomId,
        userId,
        track,
      );

      io.to(roomId).emit('queue:updated', { roomId, queue, playedTracks });

      if (advanced) {
        io.to(roomId).emit('playback:trackChanged', {
          roomId,
          previousTrackId: advanced.previousTrackId,
          currentTrack: advanced.currentTrack,
          playback: advanced.playback,
          voteSkip: advanced.voteSkip,
        });
        io.to(roomId).emit('playback:state', advanced.playback);
      }

      respondOk(ack, { queue, playedTracks, playback });
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('queue:remove', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket);
      const { roomId, queueItemId } = parsePayload(queueRemovePayloadSchema, raw);
      const queue = await queueService.removeItem(roomId, userId, queueItemId);

      io.to(roomId).emit('queue:updated', { roomId, queue });
      respondOk(ack, queue);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('queue:reorder', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket);
      const { roomId, queueItemId, targetIndex } = parsePayload(queueReorderPayloadSchema, raw);
      const queue = await queueService.reorderItem(roomId, userId, queueItemId, targetIndex);

      io.to(roomId).emit('queue:updated', { roomId, queue });
      respondOk(ack, queue);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('queue:voteSkip', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket);
      const { roomId } = parsePayload(queueVoteSkipPayloadSchema, raw);
      const { voteSkip, skipped, advanced } = await syncService.voteSkip(roomId, userId);

      io.to(roomId).emit('queue:voteUpdated', { roomId, voteSkip });

      if (skipped && advanced) {
        io.to(roomId).emit('queue:updated', {
          roomId,
          queue: advanced.queue,
          playedTracks: advanced.playedTracks,
        });
        io.to(roomId).emit('playback:trackChanged', {
          roomId,
          previousTrackId: advanced.previousTrackId,
          currentTrack: advanced.currentTrack,
          playback: advanced.playback,
          voteSkip: advanced.voteSkip,
        });
        io.to(roomId).emit('playback:state', advanced.playback);
      }

      respondOk(ack, { voteSkip, skipped });
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });
}
