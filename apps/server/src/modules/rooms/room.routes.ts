import { Router } from 'express';
import {
  canAddToQueue,
  createRoomSchema,
  joinRoomSchema,
  updateRoomSettingsSchema,
} from '@listen-together/shared';
import { z } from 'zod';
import { type AuthenticatedRequest, requireAuth } from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { AppError } from '../../utils/errors.js';
import { MAX_UPLOAD_BYTES, mediaService } from '../music/media.service.js';
import { queueService } from '../queue/queue.service.js';
import { syncService } from '../sync/sync.service.js';
import { getIO } from '../../socket/socketRef.js';
import { roomRepository } from './room.repository.js';
import { roomService } from './room.service.js';

export const roomRouter = Router();

const uuidParamSchema = z.string().uuid();

function parseRoomId(raw: string | undefined): string {
  const parsed = uuidParamSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(400, 'INVALID_INPUT', 'Invalid room ID format');
  }
  return parsed.data;
}

roomRouter.post(
  '/',
  requireAuth,
  validateBody(createRoomSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await roomService.createRoom(req.user!.sub, req.body);
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

roomRouter.post(
  '/join-by-code',
  requireAuth,
  validateBody(joinRoomSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await roomService.joinRoomByCode(req.user!.sub, req.body.inviteCode);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },
);

roomRouter.post('/:roomId/join', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = parseRoomId(req.params.roomId);
    const inviteCode =
      typeof req.body?.inviteCode === 'string' ? req.body.inviteCode : undefined;
    const result = await roomService.joinRoomById(roomId, req.user!.sub, inviteCode);
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

roomRouter.get('/:roomId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = parseRoomId(req.params.roomId);
    const { room } = await roomService.requireRoomAccess(roomId, req.user!.sub);
    const snapshot = await syncService.getRoomSnapshot(roomId);
    res.json({
      ...snapshot,
      room,
      inviteLink: roomService.buildInviteLink(room.inviteCode),
    });
  } catch (err) {
    next(err);
  }
});

roomRouter.get('/:roomId/queue', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = parseRoomId(req.params.roomId);
    await roomService.requireRoomAccess(roomId, req.user!.sub);
    const queue = await queueService.getQueue(roomId);
    res.json({ queue });
  } catch (err) {
    next(err);
  }
});

roomRouter.post(
  '/:roomId/media',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const roomId = parseRoomId(req.params.roomId);
      const { room, participant } = await roomService.requireRoomAccess(roomId, req.user!.sub);

      if (!canAddToQueue(participant.role, room)) {
        throw new AppError(403, 'FORBIDDEN', 'Host has restricted queue additions');
      }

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
        roomId,
        uploadedById: req.user!.sub,
        uploadedByName: participant.displayName,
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
  },
);

roomRouter.get(
  '/:roomId/media/:fileId/url',
  requireAuth,
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const roomId = parseRoomId(req.params.roomId);
      await roomService.requireRoomAccess(roomId, req.user!.sub);
      const fileId = req.params.fileId ?? '';
      const result = await mediaService.createSignedStreamUrl(roomId, fileId);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

roomRouter.patch(
  '/:roomId/settings',
  requireAuth,
  validateBody(updateRoomSettingsSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const roomId = parseRoomId(req.params.roomId);
      const updatedRoom = await roomService.updateSettings(roomId, req.user!.sub, req.body);

      const reorderedQueue = await queueService.rebalanceQueueForMode(
        roomId,
        updatedRoom.queueMode,
      );

      const io = getIO();
      if (io) {
        io.to(roomId).emit('room:settingsUpdated', { room: updatedRoom });
        io.to(roomId).emit('queue:updated', { roomId, queue: reorderedQueue });
      }

      res.json({
        room: updatedRoom,
        queue: reorderedQueue,
        inviteLink: roomService.buildInviteLink(updatedRoom.inviteCode),
      });
    } catch (err) {
      next(err);
    }
  },
);

roomRouter.post('/:roomId/leave', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = parseRoomId(req.params.roomId);
    const { newOwnerId, participants } = await roomService.leaveRoom(roomId, req.user!.sub);

    const io = getIO();
    if (io) {
      io.to(roomId).emit('room:participantLeft', {
        roomId,
        userId: req.user!.sub,
        newOwnerId,
        participants,
      });
    }

    res.json({ left: true, newOwnerId });
  } catch (err) {
    next(err);
  }
});

roomRouter.delete('/:roomId', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const roomId = parseRoomId(req.params.roomId);
    await roomService.closeRoom(roomId, req.user!.sub);
    await syncService.cleanupRoom(roomId);
    await mediaService.cleanupRoomMedia(roomId);

    const io = getIO();
    if (io) {
      io.to(roomId).emit('room:closed', {
        roomId,
        reason: 'The host closed this listening room.',
      });
      io.in(roomId).socketsLeave(roomId);
    }

    res.json({ closed: true });
  } catch (err) {
    next(err);
  }
});

// Helper used by socket handlers when resolving participant lists
export { roomRepository };
