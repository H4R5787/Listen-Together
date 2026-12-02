import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export const SESSION_COOKIE_NAME = 'lt_session';

export interface AuthTokenPayload {
  sub: string;
  displayName: string;
  isGuest: boolean;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthTokenPayload;
}

export function signGuestToken(payload: AuthTokenPayload): string {
  return jwt.sign(payload, env.SESSION_SECRET, {
    expiresIn: '7d',
    issuer: 'listen-together',
  });
}

export function verifyGuestToken(token: string): AuthTokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.SESSION_SECRET, {
      issuer: 'listen-together',
    });
    if (
      typeof decoded === 'object' &&
      decoded !== null &&
      typeof decoded.sub === 'string' &&
      typeof decoded.displayName === 'string'
    ) {
      return {
        sub: decoded.sub,
        displayName: decoded.displayName,
        isGuest: Boolean((decoded as Record<string, unknown>).isGuest ?? true),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function extractTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const cookieToken = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return cookieToken;
  }

  return null;
}

export function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const token = extractTokenFromRequest(req);
  if (token) {
    const payload = verifyGuestToken(token);
    if (payload) {
      req.user = payload;
    }
  }
  next();
}

export function requireAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const token = extractTokenFromRequest(req);
  if (!token) {
    next(new AppError(401, 'UNAUTHORIZED', 'Authentication session required'));
    return;
  }
  const payload = verifyGuestToken(token);
  if (!payload) {
    next(new AppError(401, 'UNAUTHORIZED', 'Invalid or expired session token'));
    return;
  }
  req.user = payload;
  next();
}
