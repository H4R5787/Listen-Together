import { Router } from 'express';
import {
  firebaseAuthExchangeSchema,
  guestAuthSchema,
  updateProfileDisplayNameSchema,
} from '@listen-together/shared';
import { env } from '../../config/env.js';
import {
  type AuthenticatedRequest,
  optionalAuth,
  requireAuth,
  SESSION_COOKIE_NAME,
} from '../../middleware/auth.js';
import { validateBody } from '../../middleware/validate.js';
import { authService } from './auth.service.js';
import { verifyFirebaseIdToken } from './firebaseToken.js';

export const authRouter = Router();

authRouter.post(
  '/guest',
  optionalAuth,
  validateBody(guestAuthSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await authService.createOrUpdateGuest(req.user?.sub, req.body);

      res.cookie(SESSION_COOKIE_NAME, result.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.COOKIE_SECURE,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post(
  '/firebase',
  validateBody(firebaseAuthExchangeSchema),
  async (req, res, next) => {
    try {
      const verified = await verifyFirebaseIdToken(req.body.idToken);
      const result = await authService.exchangeFirebaseUser(verified, req.body.displayName);

      res.cookie(SESSION_COOKIE_NAME, result.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.COOKIE_SECURE,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.patch(
  '/profile',
  requireAuth,
  validateBody(updateProfileDisplayNameSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const result = await authService.updateDisplayName(req.user!.sub, req.body.displayName);

      res.cookie(SESSION_COOKIE_NAME, result.token, {
        httpOnly: true,
        sameSite: 'lax',
        secure: env.COOKIE_SECURE,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  },
);

authRouter.post('/logout', (_req, res) => {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
  });
  res.status(200).json({ ok: true });
});

authRouter.get('/me', requireAuth, async (req: AuthenticatedRequest, res, next) => {
  try {
    const user = await authService.getUserById(req.user!.sub);
    if (!user) {
      res.status(401).json({
        error: { code: 'UNAUTHORIZED', message: 'Session no longer exists' },
      });
      return;
    }
    res.json({ user });
  } catch (err) {
    next(err);
  }
});
