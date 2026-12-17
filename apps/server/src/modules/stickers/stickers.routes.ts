import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { musicSearchRateLimiter } from '../../middleware/rateLimit.js';
import { AppError } from '../../utils/errors.js';
import { stickersService } from './stickers.service.js';

export const stickersRouter = Router();

const trendingQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(32).optional().default(24),
});

const searchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Search query is required').max(100),
  limit: z.coerce.number().int().min(1).max(32).optional().default(24),
});

stickersRouter.get('/status', requireAuth, (_req, res) => {
  res.json(stickersService.getStatus());
});

stickersRouter.get('/trending', requireAuth, musicSearchRateLimiter, async (req, res, next) => {
  try {
    const parsed = trendingQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid trending query', parsed.error.flatten());
    }
    const stickers = await stickersService.getTrending(parsed.data.limit);
    res.json({ stickers });
  } catch (err) {
    next(err);
  }
});

stickersRouter.get('/search', requireAuth, musicSearchRateLimiter, async (req, res, next) => {
  try {
    const parsed = searchQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid sticker search query', parsed.error.flatten());
    }
    const stickers = await stickersService.search(parsed.data.q, parsed.data.limit);
    res.json({ stickers });
  } catch (err) {
    next(err);
  }
});
