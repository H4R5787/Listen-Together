import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { musicSearchRateLimiter } from '../../middleware/rateLimit.js';
import { AppError } from '../../utils/errors.js';
import { musicService } from './music.service.js';

export const musicRouter = Router();

const searchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Search query is required').max(150),
  limit: z.coerce.number().int().min(1).max(20).optional().default(12),
});

musicRouter.get('/status', (_req, res) => {
  res.json(musicService.getStatus());
});

musicRouter.get('/search', requireAuth, musicSearchRateLimiter, async (req, res, next) => {
  try {
    const parsed = searchQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid search query', parsed.error.flatten());
    }

    const results = await musicService.search(parsed.data.q, parsed.data.limit);
    res.json({
      results,
      providerStatus: musicService.getStatus(),
    });
  } catch (err) {
    next(err);
  }
});

musicRouter.get('/resolve', requireAuth, musicSearchRateLimiter, async (req, res, next) => {
  try {
    const url = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!url) {
      throw new AppError(400, 'INVALID_INPUT', 'Query parameter "url" is required');
    }

    const track = await musicService.resolveTrack(url);
    if (!track) {
      throw new AppError(404, 'NOT_FOUND', 'Could not resolve a playable YouTube video from that URL or ID');
    }

    res.json({ track });
  } catch (err) {
    next(err);
  }
});
