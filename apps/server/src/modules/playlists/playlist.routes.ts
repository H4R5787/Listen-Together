import { Router } from 'express';
import { z } from 'zod';
import {
  addPlaylistTrackSchema,
  addPlaylistTracksBatchSchema,
  createPlaylistSchema,
  updatePlaylistSchema,
} from '@listen-together/shared';
import {
  type AuthenticatedRequest,
  requireAuth,
  requireRegisteredAccount,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { getIO } from '../../socket/socketRef.js';
import { AppError } from '../../utils/errors.js';
import { MAX_UPLOAD_BYTES, mediaService } from '../music/media.service.js';
import { queueService } from '../queue/queue.service.js';
import { roomService } from '../rooms/room.service.js';
import { syncService } from '../sync/sync.service.js';
import { playlistService } from './playlist.service.js';

export const playlistRouter = Router();

const playlistParamsSchema = z.object({
  playlistId: z.string().uuid('Invalid playlist ID'),
});

const playlistTrackParamsSchema = z.object({
  playlistId: z.string().uuid('Invalid playlist ID'),
  itemId: z.string().uuid('Invalid playlist track ID'),
});

playlistRouter.use(requireAuth, requireRegisteredAccount);

playlistRouter.post('/media', async (req: AuthenticatedRequest, res, next) => {
  try {
    const contentLengthHeader = Number(req.header('content-length'));
    if (Number.isFinite(contentLengthHeader) && contentLengthHeader > MAX_UPLOAD_BYTES) {
      throw new AppError(413, 'INVALID_INPUT', 'Uploaded file exceeds the 500 MB size limit');
    }

    const rawHeaderName = req.header('x-file-name') ?? '';
    let originalFilename = 'media';
    if (rawHeaderName) {
      try {
        originalFilename = decodeURIComponent(rawHeaderName);
      } catch {
        originalFilename = rawHeaderName;
      }
    }

    const rawDuration = req.header('x-duration-ms');
    const parsedDuration =
      rawDuration !== undefined && rawDuration !== '' ? Number(rawDuration) : null;

    const { track, record } = await mediaService.saveUploadedMediaStream({
      roomId: null,
      ownerId: req.user!.sub,
      uploadedById: req.user!.sub,
      uploadedByName: req.user!.displayName,
      originalFilename,
      contentType: req.header('content-type') ?? '',
      stream: req,
      durationMs: Number.isFinite(parsedDuration) ? parsedDuration : null,
    });

    res.status(201).json({
      track,
      media: {
        fileId: record.fileId,
        kind: record.kind,
        mimeType: record.mimeType,
        sizeBytes: record.sizeBytes,
      },
    });
  } catch (err) {
    next(err);
  }
});

playlistRouter.get('/', async (req: AuthenticatedRequest, res, next) => {
  try {
    const playlists = await playlistService.listUserPlaylists(req.user!.sub);
    res.json({ playlists });
  } catch (err) {
    next(err);
  }
});

playlistRouter.post(
  '/',
  validateBody(createPlaylistSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const playlist = await playlistService.createPlaylist(req.user!.sub, req.body);
      res.status(201).json({ playlist });
    } catch (err) {
      next(err);
    }
  },
);

playlistRouter.patch(
  '/:playlistId',
  validateBody(updatePlaylistSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const params = playlistParamsSchema.safeParse(req.params);
      if (!params.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid playlist ID');
      }
      const playlist = await playlistService.updatePlaylist(
        req.user!.sub,
        params.data.playlistId,
        req.body,
      );

      let syncedRoomCount = 0;
      if (req.body.playbackPermission !== undefined) {
        const syncedRooms = await roomService.syncPlaylistPermissionToActiveRooms(
          playlist.id,
          req.user!.sub,
          playlist.playbackPermission,
        );
        syncedRoomCount = syncedRooms.length;

        const io = getIO();
        for (const room of syncedRooms) {
          const reorderedQueue = await queueService.rebalanceQueueForMode(
            room.id,
            room.queueMode,
          );
          const voteSkip =
            room.queueMode === 'HOST_ONLY'
              ? await syncService.clearVoteSkipForRoom(room.id)
              : null;

          if (io) {
            io.to(room.id).emit('room:settingsUpdated', { room });
            io.to(room.id).emit('queue:updated', { roomId: room.id, queue: reorderedQueue });
            if (voteSkip) {
              io.to(room.id).emit('queue:voteUpdated', { roomId: room.id, voteSkip });
            }
          }
        }
      }

      res.json({ playlist, syncedRoomCount });
    } catch (err) {
      next(err);
    }
  },
);

playlistRouter.delete('/:playlistId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const params = playlistParamsSchema.safeParse(req.params);
    if (!params.success) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid playlist ID');
    }
    const result = await playlistService.deletePlaylist(req.user!.sub, params.data.playlistId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

playlistRouter.post(
  '/:playlistId/tracks',
  validateBody(addPlaylistTrackSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const params = playlistParamsSchema.safeParse(req.params);
      if (!params.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid playlist ID');
      }
      const result = await playlistService.addTracksToPlaylist(
        req.user!.sub,
        params.data.playlistId,
        [req.body.track],
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

playlistRouter.post(
  '/:playlistId/tracks/batch',
  validateBody(addPlaylistTracksBatchSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const params = playlistParamsSchema.safeParse(req.params);
      if (!params.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid playlist ID');
      }
      const result = await playlistService.addTracksToPlaylist(
        req.user!.sub,
        params.data.playlistId,
        req.body.tracks,
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

playlistRouter.delete('/:playlistId/tracks/:itemId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const params = playlistTrackParamsSchema.safeParse(req.params);
    if (!params.success) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid playlist or track identifier');
    }
    const playlist = await playlistService.removeTrackFromPlaylist(
      req.user!.sub,
      params.data.playlistId,
      params.data.itemId,
    );
    res.json({ playlist });
  } catch (err) {
    next(err);
  }
});
