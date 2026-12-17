import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import {
  adminAnnounceSchema,
  adminLoginSchema,
  adminPlaybackActionSchema,
  adminSetupSchema,
  updateRoomSettingsSchema,
} from '@listen-together/shared';
import { env } from '../../config/env.js';
import { validateBody } from '../../middleware/validate.js';
import { AppError } from '../../utils/errors.js';
import { adminService } from './admin.service.js';
import {
  type AdminAuthenticatedRequest,
  adminAuthService,
  requireAdmin,
} from './adminAuth.service.js';

const roomIdParamSchema = z.object({
  roomId: z.string().uuid('Invalid room ID'),
});

const roomUserParamSchema = z.object({
  roomId: z.string().uuid('Invalid room ID'),
  userId: z.string().uuid('Invalid user ID'),
});

const roomQueueParamSchema = z.object({
  roomId: z.string().uuid('Invalid room ID'),
  queueItemId: z.string().uuid('Invalid queue item ID'),
});

const roomMessageParamSchema = z.object({
  roomId: z.string().uuid('Invalid room ID'),
  messageId: z.string().uuid('Invalid message ID'),
});

const adminAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.IS_TEST ? 500 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (_req, res) => {
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many admin sign-in attempts. Please wait a few minutes.',
      },
    });
  },
});

export const adminRouter = Router();

adminRouter.get('/auth/status', async (_req, res, next) => {
  try {
    const status = await adminAuthService.getAuthStatus();
    res.json(status);
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/auth/setup',
  adminAuthLimiter,
  validateBody(adminSetupSchema),
  async (req, res, next) => {
    try {
      const result = await adminAuthService.setupInitialAdmin({
        username: req.body.username,
        email: req.body.email,
        passcode: req.body.passcode,
      });
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/auth/login',
  adminAuthLimiter,
  validateBody(adminLoginSchema),
  async (req, res, next) => {
    try {
      const result = await adminAuthService.login(req.body.identifier, req.body.passcode);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.get('/overview', requireAdmin, async (_req, res, next) => {
  try {
    const dashboard = await adminService.getDashboard();
    res.json(dashboard);
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/rooms/:roomId', requireAdmin, async (req, res, next) => {
  try {
    const parsed = roomIdParamSchema.safeParse(req.params);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid room ID');
    }
    const detail = await adminService.getRoomDetail(parsed.data.roomId);
    res.json(detail);
  } catch (err) {
    next(err);
  }
});

adminRouter.post(
  '/rooms/:roomId/enter',
  requireAdmin,
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const parsed = roomIdParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid room ID');
      }
      const result = await adminService.enterRoomAsAdmin(
        parsed.data.roomId,
        req.admin?.username ?? 'admin',
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post('/rooms/:roomId/close', requireAdmin, async (req, res, next) => {
  try {
    const parsed = roomIdParamSchema.safeParse(req.params);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid room ID');
    }
    const result = await adminService.closeRoomAsAdmin(parsed.data.roomId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

adminRouter.delete('/rooms/:roomId', requireAdmin, async (req, res, next) => {
  try {
    const parsed = roomIdParamSchema.safeParse(req.params);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid room ID');
    }
    const result = await adminService.deleteRoomAsAdmin(parsed.data.roomId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

adminRouter.patch(
  '/rooms/:roomId/settings',
  requireAdmin,
  validateBody(updateRoomSettingsSchema),
  async (req, res, next) => {
    try {
      const parsed = roomIdParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid room ID');
      }
      const result = await adminService.updateRoomSettingsAsAdmin(parsed.data.roomId, req.body);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/rooms/:roomId/participants/:userId/remove',
  requireAdmin,
  async (req, res, next) => {
    try {
      const parsed = roomUserParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid room or user ID');
      }
      const result = await adminService.removeParticipantAsAdmin(
        parsed.data.roomId,
        parsed.data.userId,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/rooms/:roomId/participants/:userId/make-host',
  requireAdmin,
  async (req, res, next) => {
    try {
      const parsed = roomUserParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid room or user ID');
      }
      const result = await adminService.promoteParticipantToHost(
        parsed.data.roomId,
        parsed.data.userId,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/rooms/:roomId/playback',
  requireAdmin,
  validateBody(adminPlaybackActionSchema),
  async (req, res, next) => {
    try {
      const parsed = roomIdParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid room ID');
      }
      const result = await adminService.controlRoomPlayback(parsed.data.roomId, req.body.action);
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.delete(
  '/rooms/:roomId/queue/:queueItemId',
  requireAdmin,
  async (req, res, next) => {
    try {
      const parsed = roomQueueParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid room or queue item ID');
      }
      const result = await adminService.removeQueueItemAsAdmin(
        parsed.data.roomId,
        parsed.data.queueItemId,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.delete(
  '/rooms/:roomId/messages/:messageId',
  requireAdmin,
  async (req, res, next) => {
    try {
      const parsed = roomMessageParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid room or message ID');
      }
      const result = await adminService.deleteChatMessageAsAdmin(
        parsed.data.roomId,
        parsed.data.messageId,
      );
      res.json(result);
    } catch (err) {
      next(err);
    }
  },
);

adminRouter.post(
  '/rooms/:roomId/announce',
  requireAdmin,
  validateBody(adminAnnounceSchema),
  async (req: AdminAuthenticatedRequest, res, next) => {
    try {
      const parsed = roomIdParamSchema.safeParse(req.params);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_INPUT', 'Invalid room ID');
      }
      const result = await adminService.sendAnnouncementAsAdmin(
        parsed.data.roomId,
        req.body.message,
        req.admin?.username ?? 'admin',
      );
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  },
);
