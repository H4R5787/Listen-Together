import {
  playbackControlSchema,
  playbackSeekSchema,
  playbackTrackEndedSchema,
} from '@listen-together/shared';
import { syncService } from '../../modules/sync/sync.service.js';
import {
  checkSocketRateLimit,
  parsePayload,
  respondErr,
  respondOk,
  type TypedSocket,
} from '../helpers.js';
import type { TypedSocketServer } from '../socketRef.js';

export function registerPlaybackHandlers(io: TypedSocketServer, socket: TypedSocket): void {
  const userId = socket.data.user.sub;

  socket.on('playback:play', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket);
      const { roomId, expectedStateVersion } = parsePayload(playbackControlSchema, raw);
      const { state, advanced } = await syncService.play(roomId, userId, expectedStateVersion);

      if (advanced) {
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
      }

      io.to(roomId).emit('playback:state', state);
      respondOk(ack, state);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('playback:pause', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket);
      const { roomId, expectedStateVersion } = parsePayload(playbackControlSchema, raw);
      const state = await syncService.pause(roomId, userId, expectedStateVersion);

      io.to(roomId).emit('playback:state', state);
      respondOk(ack, state);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('playback:seek', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket);
      const { roomId, positionMs, expectedStateVersion } = parsePayload(playbackSeekSchema, raw);
      const state = await syncService.seek(roomId, userId, positionMs, expectedStateVersion);

      io.to(roomId).emit('playback:state', state);
      respondOk(ack, state);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('playback:skip', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket);
      const { roomId, expectedStateVersion } = parsePayload(playbackControlSchema, raw);
      const advanced = await syncService.skip(roomId, userId, expectedStateVersion);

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
      respondOk(ack, advanced.playback);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('playback:previous', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket);
      const { roomId, expectedStateVersion } = parsePayload(playbackControlSchema, raw);
      const { state, advanced } = await syncService.previous(roomId, userId, expectedStateVersion);

      if (advanced) {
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
      }

      io.to(roomId).emit('playback:state', state);
      respondOk(ack, state);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('playback:trackEnded', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket);
      const { roomId, trackId, stateVersion } = parsePayload(playbackTrackEndedSchema, raw);
      const { advanced, result, state } = await syncService.handleTrackEnded(
        roomId,
        trackId,
        stateVersion,
        userId,
      );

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

      respondOk(ack, state);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });
}
