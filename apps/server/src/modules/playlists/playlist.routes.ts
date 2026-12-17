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
import { AppError } from '../../utils/errors.js';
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
      res.json({ playlist });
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
