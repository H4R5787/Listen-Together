import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import type { AdminProfileDTO } from '@listen-together/shared';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../utils/errors.js';

const scrypt = promisify(scryptCb);
const ADMIN_CREDENTIAL_ID = 'primary';
const ADMIN_TOKEN_ISSUER = 'listen-together-admin';

export interface AdminTokenPayload {
  sub: 'admin';
  role: 'ADMIN';
  username: string;
}

export interface AdminAuthenticatedRequest extends Request {
  admin?: AdminTokenPayload;
}

interface StoredAdminCredential {
  username: string;
  email: string | null;
  passwordHash: string;
}

// Fallback in-memory credential cache in case PostgreSQL lacks the updated AdminCredential table yet.
let memoryFallbackCredential: StoredAdminCredential | null = null;
let setupLock = false;

function timingSafeEqualStrings(a: string, b: string): boolean {
  const hashA = createHash('sha256').update(a, 'utf8').digest();
  const hashB = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(hashA, hashB);
}

async function hashPasscode(passcode: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  const derived = (await scrypt(passcode, salt, 64)) as Buffer;
  return `${salt}:${derived.toString('hex')}`;
}

async function verifyPasscodeHash(passcode: string, stored: string): Promise<boolean> {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = (await scrypt(passcode, salt, expectedBuf.length)) as Buffer;
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}

async function readStoredCredential(): Promise<StoredAdminCredential | null> {
  if (memoryFallbackCredential) {
    return memoryFallbackCredential;
  }
  if (!prisma.adminCredential) {
    return null;
  }
  try {
    const row = await prisma.adminCredential.findUnique({ where: { id: ADMIN_CREDENTIAL_ID } });
    if (row?.passwordHash && row?.username) {
      memoryFallbackCredential = {
        username: row.username.trim().toLowerCase(),
        email: row.email ? row.email.trim().toLowerCase() : null,
        passwordHash: row.passwordHash,
      };
      return memoryFallbackCredential;
    }
  } catch {
    // Ignore missing/outdated table when external Postgres has not pushed schema yet.
  }
  return null;
}

async function saveStoredCredential(credential: StoredAdminCredential): Promise<void> {
  memoryFallbackCredential = credential;
  if (!prisma.adminCredential) {
    return;
  }
  try {
    await prisma.adminCredential.upsert({
      where: { id: ADMIN_CREDENTIAL_ID },
      create: {
        id: ADMIN_CREDENTIAL_ID,
        username: credential.username,
        email: credential.email,
        passwordHash: credential.passwordHash,
      },
      update: {
        username: credential.username,
        email: credential.email,
        passwordHash: credential.passwordHash,
      },
    });
  } catch {
    // Fallback credential remains stored safely in server memory for this runtime.
  }
}

export function signAdminToken(username: string): string {
  return jwt.sign(
    { sub: 'admin', role: 'ADMIN', username } satisfies AdminTokenPayload,
    env.SESSION_SECRET,
    {
      expiresIn: '12h',
      issuer: ADMIN_TOKEN_ISSUER,
    },
  );
}

export function verifyAdminToken(token: string): AdminTokenPayload | null {
  try {
    const decoded = jwt.verify(token, env.SESSION_SECRET, {
      issuer: ADMIN_TOKEN_ISSUER,
    });
    if (
      typeof decoded === 'object' &&
      decoded !== null &&
      (decoded as Record<string, unknown>).sub === 'admin' &&
      (decoded as Record<string, unknown>).role === 'ADMIN'
    ) {
      const rawUsername = (decoded as Record<string, unknown>).username;
      return {
        sub: 'admin',
        role: 'ADMIN',
        username: typeof rawUsername === 'string' && rawUsername ? rawUsername : 'admin',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function requireAdmin(
  req: AdminAuthenticatedRequest,
  _res: Response,
  next: NextFunction,
): void {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    next(new AppError(401, 'UNAUTHORIZED', 'Admin authentication required'));
    return;
  }
  const token = authHeader.slice(7).trim();
  const payload = verifyAdminToken(token);
  if (!payload) {
    next(new AppError(401, 'UNAUTHORIZED', 'Invalid or expired admin session'));
    return;
  }
  req.admin = payload;
  next();
}

export class AdminAuthService {
  async getAuthStatus(): Promise<{ setupRequired: boolean; envConfigured: boolean }> {
    const envConfigured = env.ADMIN_PASSCODE.trim().length > 0;
    if (envConfigured) {
      return { setupRequired: false, envConfigured: true };
    }
    const stored = await readStoredCredential();
    return {
      setupRequired: stored === null,
      envConfigured: false,
    };
  }

  async setupInitialAdmin(input: {
    username: string;
    email?: string;
    passcode: string;
  }): Promise<{ token: string; admin: AdminProfileDTO }> {
    if (env.ADMIN_PASSCODE.trim().length > 0) {
      throw new AppError(409, 'CONFLICT', 'Admin credentials are already configured via environment');
    }

    if (setupLock) {
      throw new AppError(409, 'CONFLICT', 'Admin setup is already in progress');
    }
    setupLock = true;
    try {
      const existing = await readStoredCredential();
      if (existing !== null) {
        throw new AppError(409, 'CONFLICT', 'Admin account has already been claimed');
      }

      const username = input.username.trim().toLowerCase();
      const email = input.email?.trim() ? input.email.trim().toLowerCase() : null;
      const passwordHash = await hashPasscode(input.passcode);

      await saveStoredCredential({ username, email, passwordHash });
      return {
        token: signAdminToken(username),
        admin: { username, email },
      };
    } finally {
      setupLock = false;
    }
  }

  async login(
    identifier: string,
    passcode: string,
  ): Promise<{ token: string; admin: AdminProfileDTO }> {
    const normalizedIdentifier = identifier.trim().toLowerCase();
    const envPasscode = env.ADMIN_PASSCODE.trim();

    if (envPasscode.length > 0) {
      const configuredUsername = env.ADMIN_USERNAME.trim().toLowerCase();
      const configuredEmail = env.ADMIN_EMAIL.trim().toLowerCase();
      const expectedUser = configuredUsername || (configuredEmail ? '' : 'admin');

      const usernameMatches = expectedUser
        ? timingSafeEqualStrings(normalizedIdentifier, expectedUser)
        : false;
      const emailMatches = configuredEmail
        ? timingSafeEqualStrings(normalizedIdentifier, configuredEmail)
        : false;
      const passwordMatches = timingSafeEqualStrings(passcode, envPasscode);

      if ((!usernameMatches && !emailMatches) || !passwordMatches) {
        throw new AppError(401, 'UNAUTHORIZED', 'Invalid admin username/email or password');
      }

      const resolvedUsername = expectedUser || configuredEmail || 'admin';
      return {
        token: signAdminToken(resolvedUsername),
        admin: {
          username: resolvedUsername,
          email: configuredEmail || null,
        },
      };
    }

    const stored = await readStoredCredential();
    if (!stored) {
      throw new AppError(409, 'CONFLICT', 'Admin account must be set up first');
    }

    const usernameMatches = timingSafeEqualStrings(normalizedIdentifier, stored.username);
    const emailMatches = stored.email
      ? timingSafeEqualStrings(normalizedIdentifier, stored.email)
      : false;
    const passwordMatches = await verifyPasscodeHash(passcode, stored.passwordHash);

    if ((!usernameMatches && !emailMatches) || !passwordMatches) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid admin username/email or password');
    }

    return {
      token: signAdminToken(stored.username),
      admin: {
        username: stored.username,
        email: stored.email,
      },
    };
  }
}

export const adminAuthService = new AdminAuthService();
