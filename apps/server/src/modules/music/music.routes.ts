import fs from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import {
  extractTokenFromRequest,
  requireAuth,
  verifyGuestToken,
} from '../../middleware/auth.js';
import { musicSearchRateLimiter } from '../../middleware/rateLimit.js';
import { AppError } from '../../utils/errors.js';
import { roomService } from '../rooms/room.service.js';
import { mediaService } from './media.service.js';
import { musicService } from './music.service.js';

export const musicRouter = Router();

const searchQuerySchema = z.object({
  q: z.string().trim().min(1, 'Search query is required').max(150),
  limit: z.coerce.number().int().min(1).max(20).optional().default(12),
});

const suggestQuerySchema = z.object({
  q: z.string().trim().min(1, 'Search query is required').max(100),
  limit: z.coerce.number().int().min(1).max(12).optional().default(8),
  hl: z.string().trim().regex(/^[a-z]{2}$/i).optional(),
  gl: z.string().trim().regex(/^[a-z]{2}$/i).optional(),
});

const uuidSchema = z.string().uuid();

musicRouter.get('/status', (_req, res) => {
  res.json(musicService.getStatus());
});

musicRouter.get('/suggest', requireAuth, async (req, res, next) => {
  try {
    const parsed = suggestQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid suggest query', parsed.error.flatten());
    }

    const suggestions = await musicService.suggestKeywords(parsed.data.q, parsed.data.limit, {
      hl: parsed.data.hl,
      gl: parsed.data.gl,
    });
    res.json({ suggestions });
  } catch (err) {
    next(err);
  }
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

musicRouter.get('/stream/:roomId/:fileId', async (req, res, next) => {
  try {
    const parsedRoomId = uuidSchema.safeParse(req.params.roomId);
    if (!parsedRoomId.success) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid room ID format');
    }
    const roomId = parsedRoomId.data;
    const fileId = req.params.fileId ?? '';

    const exp = typeof req.query.exp === 'string' ? req.query.exp : '';
    const sig = typeof req.query.sig === 'string' ? req.query.sig : '';

    const sigValid =
      exp.length > 0 &&
      sig.length > 0 &&
      mediaService.verifyStreamSignature(roomId, fileId, exp, sig);

    if (!sigValid) {
      const token = extractTokenFromRequest(req);
      const payload = token ? verifyGuestToken(token) : null;
      if (!payload) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication or valid media signature required');
      }
      await roomService.requireRoomAccess(roomId, payload.sub);
    }

    const { filePath, sizeBytes, record } = await mediaService.getReadableMediaFile(roomId, fileId);

    res.setHeader('Content-Type', record.mimeType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    const rangeHeader = req.headers.range;
    if (rangeHeader && rangeHeader.startsWith('bytes=')) {
      const firstRange = rangeHeader.slice('bytes='.length).split(',')[0]?.trim() ?? '';
      const dashIdx = firstRange.indexOf('-');
      const startStr = dashIdx >= 0 ? firstRange.slice(0, dashIdx).trim() : '';
      const endStr = dashIdx >= 0 ? firstRange.slice(dashIdx + 1).trim() : '';

      let start: number;
      let end: number;
      if (startStr === '' && endStr !== '') {
        const suffixLength = Number(endStr);
        start = Number.isInteger(suffixLength) && suffixLength > 0 ? Math.max(0, sizeBytes - suffixLength) : -1;
        end = sizeBytes - 1;
      } else {
        start = startStr ? Number(startStr) : 0;
        end = endStr ? Math.min(Number(endStr), sizeBytes - 1) : sizeBytes - 1;
      }

      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        end < start ||
        start >= sizeBytes
      ) {
        res.status(416).setHeader('Content-Range', `bytes */${sizeBytes}`).end();
        return;
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${sizeBytes}`);
      res.setHeader('Content-Length', String(chunkSize));

      const stream = fs.createReadStream(filePath, { start, end });
      stream.on('error', (err) => {
        if (!res.headersSent) next(err);
        else res.destroy(err);
      });
      stream.pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(sizeBytes));
    const stream = fs.createReadStream(filePath);
    stream.on('error', (err) => {
      if (!res.headersSent) next(err);
      else res.destroy(err);
    });
    stream.pipe(res);
  } catch (err) {
    next(err);
  }
});
