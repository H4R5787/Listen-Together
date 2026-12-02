import type { UserDTO } from '@listen-together/shared';
import { prisma } from '../../db/prisma.js';
import { signGuestToken } from '../../middleware/auth.js';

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
    let record;

    if (existingUserId) {
      const existing = await prisma.user.findUnique({ where: { id: existingUserId } });
      if (existing) {
        record = await prisma.user.update({
          where: { id: existingUserId },
          data: {
            displayName: input.displayName,
            ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
          },
        });
      }
    }

    if (!record) {
      record = await prisma.user.create({
        data: {
          displayName: input.displayName,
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

  async getUserById(userId: string): Promise<UserDTO | null> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    return user ? toUserDTO(user) : null;
  }
}

export const authService = new AuthService();
