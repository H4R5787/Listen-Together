import { createHash } from 'node:crypto';
import type { UserDTO } from '@listen-together/shared';
import { prisma } from '../../db/prisma.js';
import { signGuestToken } from '../../middleware/auth.js';
import { AppError } from '../../utils/errors.js';
import type { VerifiedFirebaseUser } from './firebaseToken.js';

export function firebaseUidToUuid(uid: string): string {
  const bytes = Buffer.from(createHash('sha256').update(`listen-together:firebase:${uid}`).digest().subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function normalizeDisplayName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 32);
}

export function toUserDTO(user: {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  isGuest: boolean;
  createdAt: Date;
}): UserDTO {
  return {
    id: user.id,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl,
    isGuest: user.isGuest,
    createdAt: user.createdAt.toISOString(),
  };
}

export class AuthService {
  async createOrUpdateGuest(
    existingUserId: string | undefined,
    input: { displayName: string; avatarUrl?: string | null },
  ): Promise<{ user: UserDTO; token: string }> {
    const normalizedName = normalizeDisplayName(input.displayName);
    let record;

    if (existingUserId) {
      const existing = await prisma.user.findUnique({ where: { id: existingUserId } });
      if (existing) {
        record = await prisma.user.update({
          where: { id: existingUserId },
          data: {
            displayName: normalizedName,
            ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
          },
        });
      }
    }

    if (!record) {
      record = await prisma.user.create({
        data: {
          displayName: normalizedName,
          avatarUrl: input.avatarUrl ?? null,
          isGuest: true,
        },
      });
    }

    const token = signGuestToken({
      sub: record.id,
      displayName: record.displayName,
      isGuest: record.isGuest,
    });

    return {
      user: toUserDTO(record),
      token,
    };
  }

  async exchangeFirebaseUser(
    firebaseUser: VerifiedFirebaseUser,
    requestedDisplayName?: string,
  ): Promise<{ user: UserDTO; token: string }> {
    const userId = firebaseUidToUuid(firebaseUser.uid);
    const emailFallback = firebaseUser.email.split('@')[0] || 'Listener';
    const candidateName = normalizeDisplayName(
      requestedDisplayName ?? firebaseUser.name ?? emailFallback,
    ) || 'Listener';

    const existing = await prisma.user.findUnique({ where: { id: userId } });
    let record;

    if (existing) {
      const nextDisplayName = requestedDisplayName ? candidateName : existing.displayName;
      record = await prisma.user.update({
        where: { id: userId },
        data: {
          displayName: nextDisplayName,
          isGuest: false,
          ...(firebaseUser.picture && !existing.avatarUrl ? { avatarUrl: firebaseUser.picture } : {}),
        },
      });
    } else {
      try {
        record = await prisma.user.create({
          data: {
            id: userId,
            displayName: candidateName,
            avatarUrl: firebaseUser.picture,
            isGuest: false,
          },
        });
      } catch {
        const raced = await prisma.user.findUnique({ where: { id: userId } });
        if (!raced) {
          throw new AppError(500, 'INTERNAL_ERROR', 'Unable to provision user account');
        }
        record = await prisma.user.update({
          where: { id: userId },
          data: {
            displayName: requestedDisplayName ? candidateName : raced.displayName,
            isGuest: false,
            ...(firebaseUser.picture && !raced.avatarUrl ? { avatarUrl: firebaseUser.picture } : {}),
          },
        });
      }
    }

    const token = signGuestToken({
      sub: record.id,
      displayName: record.displayName,
      isGuest: false,
    });

    return {
      user: toUserDTO(record),
      token,
    };
  }

  async updateDisplayName(
    userId: string,
    displayName: string,
  ): Promise<{ user: UserDTO; token: string }> {
    const existing = await prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      throw new AppError(401, 'UNAUTHORIZED', 'Account session no longer exists');
    }

    const normalizedName = normalizeDisplayName(displayName);
    if (!normalizedName) {
      throw new AppError(400, 'INVALID_INPUT', 'Display name is required');
    }

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { displayName: normalizedName },
    });

    const token = signGuestToken({
      sub: updated.id,
      displayName: updated.displayName,
      isGuest: updated.isGuest,
    });

    return {
      user: toUserDTO(updated),
      token,
    };
  }

  async getUserById(userId: string): Promise<UserDTO | null> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    return user ? toUserDTO(user) : null;
  }

  async ensureUserFromToken(payload: {
    sub: string;
    displayName: string;
    isGuest: boolean;
  }): Promise<void> {
    const existing = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (existing) return;

    const normalizedName = normalizeDisplayName(payload.displayName);
    if (!normalizedName) return;

    try {
      await prisma.user.create({
        data: {
          id: payload.sub,
          displayName: normalizedName,
          avatarUrl: null,
          isGuest: payload.isGuest,
        },
      });
    } catch {
      // Ignore concurrent insert race for the same user id
    }
  }
}

export const authService = new AuthService();
