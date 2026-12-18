import { randomBytes } from 'node:crypto';
import {
  parseStickerMessage,
  type ChatMessageDTO,
  type PlaybackStateDTO,
  type QueueItemDTO,
  type RoomDTO,
  type RoomParticipantDTO,
  type RoomPrivacy,
  type QueueMode,
} from '@listen-together/shared';
import { prisma } from '../../db/prisma.js';
import { toTrackDTO } from '../music/music.service.js';

const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export function generateInviteCode(length = 10): string {
  const bytes = randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += INVITE_ALPHABET[bytes[i]! % INVITE_ALPHABET.length];
  }
  return code;
}

export function normalizeInviteCode(code: string): string {
  return code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

export function toRoomDTO(room: {
  id: string;
  name: string;
  ownerId: string;
  sourcePlaylistId?: string | null;
  inviteCode: string;
  privacy: RoomPrivacy;
  queueMode: QueueMode;
  voteSkipThreshold: number;
  maxParticipants?: number;
  allowParticipantControl: boolean;
  allowParticipantQueue: boolean;
  isClosed: boolean;
  createdAt: Date;
}): RoomDTO {
  return {
    id: room.id,
    name: room.name,
    ownerId: room.ownerId,
    sourcePlaylistId: room.sourcePlaylistId ?? null,
    inviteCode: room.inviteCode,
    privacy: room.privacy,
    queueMode: room.queueMode,
    voteSkipThreshold: room.voteSkipThreshold,
    maxParticipants: room.maxParticipants ?? 10,
    allowParticipantControl: room.allowParticipantControl,
    allowParticipantQueue: room.allowParticipantQueue,
    isClosed: room.isClosed,
    createdAt: room.createdAt.toISOString(),
  };
}

export function toParticipantDTO(p: {
  id: string;
  userId: string;
  role: 'HOST' | 'PARTICIPANT';
  isConnected: boolean;
  joinedAt: Date;
  lastSeenAt: Date;
  user: { displayName: string; avatarUrl: string | null };
}): RoomParticipantDTO {
  return {
    id: p.id,
    userId: p.userId,
    displayName: p.user.displayName,
    avatarUrl: p.user.avatarUrl,
    role: p.role,
    isConnected: p.isConnected,
    joinedAt: p.joinedAt.toISOString(),
    lastSeenAt: p.lastSeenAt.toISOString(),
  };
}

export class RoomRepository {
  async createRoom(params: {
    name: string;
    ownerId: string;
    sourcePlaylistId?: string | null;
    privacy: RoomPrivacy;
    queueMode: QueueMode;
    voteSkipThreshold: number;
    maxParticipants: number;
    allowParticipantControl: boolean;
    allowParticipantQueue: boolean;
  }): Promise<RoomDTO> {
    const inviteCode = generateInviteCode(10);

    const room = await prisma.$transaction(async (tx) => {
      const created = await tx.room.create({
        data: {
          name: params.name,
          ownerId: params.ownerId,
          sourcePlaylistId: params.sourcePlaylistId ?? null,
          inviteCode,
          privacy: params.privacy,
          queueMode: params.queueMode,
          voteSkipThreshold: params.voteSkipThreshold,
          maxParticipants: params.maxParticipants,
          allowParticipantControl: params.allowParticipantControl,
          allowParticipantQueue: params.allowParticipantQueue,
        },
      });

      await tx.roomParticipant.create({
        data: {
          roomId: created.id,
          userId: params.ownerId,
          role: 'HOST',
          isConnected: false,
        },
      });

      await tx.playbackState.create({
        data: {
          roomId: created.id,
          currentTrackId: null,
          isPlaying: false,
          positionMs: 0,
          startedAtServerTime: BigInt(0),
          stateVersion: 1,
        },
      });

      return created;
    });

    return toRoomDTO(room);
  }

  async findById(roomId: string): Promise<RoomDTO | null> {
    const room = await prisma.room.findUnique({ where: { id: roomId } });
    return room ? toRoomDTO(room) : null;
  }

  async findByInviteCode(inviteCode: string): Promise<RoomDTO | null> {
    const normalized = normalizeInviteCode(inviteCode);
    if (!normalized) return null;
    const room = await prisma.room.findUnique({ where: { inviteCode: normalized } });
    return room ? toRoomDTO(room) : null;
  }

  async findActiveRoomsBySourcePlaylist(
    playlistId: string,
    ownerId: string,
  ): Promise<RoomDTO[]> {
    const rows = await prisma.room.findMany({
      where: {
        sourcePlaylistId: playlistId,
        ownerId,
        isClosed: false,
      },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toRoomDTO);
  }

  async getParticipant(roomId: string, userId: string): Promise<RoomParticipantDTO | null> {
    const p = await prisma.roomParticipant.findUnique({
      where: { roomId_userId: { roomId, userId } },
      include: { user: { select: { displayName: true, avatarUrl: true } } },
    });
    return p ? toParticipantDTO(p) : null;
  }

  async upsertParticipant(
    roomId: string,
    userId: string,
    role: 'HOST' | 'PARTICIPANT',
    isConnected: boolean,
  ): Promise<RoomParticipantDTO> {
    const p = await prisma.roomParticipant.upsert({
      where: { roomId_userId: { roomId, userId } },
      update: {
        isConnected,
        lastSeenAt: new Date(),
      },
      create: {
        roomId,
        userId,
        role,
        isConnected,
      },
      include: { user: { select: { displayName: true, avatarUrl: true } } },
    });
    return toParticipantDTO(p);
  }

  async setParticipantConnected(
    roomId: string,
    userId: string,
    isConnected: boolean,
  ): Promise<RoomParticipantDTO | null> {
    try {
      const p = await prisma.roomParticipant.update({
        where: { roomId_userId: { roomId, userId } },
        data: { isConnected, lastSeenAt: new Date() },
        include: { user: { select: { displayName: true, avatarUrl: true } } },
      });
      return toParticipantDTO(p);
    } catch {
      return null;
    }
  }

  async listParticipants(roomId: string): Promise<RoomParticipantDTO[]> {
    const rows = await prisma.roomParticipant.findMany({
      where: { roomId },
      include: { user: { select: { displayName: true, avatarUrl: true } } },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    });
    return rows.map(toParticipantDTO);
  }

  async removeParticipant(roomId: string, userId: string): Promise<void> {
    await prisma.roomParticipant.deleteMany({
      where: { roomId, userId },
    });
  }

  async transferOwnership(roomId: string, newOwnerId: string): Promise<RoomDTO> {
    const updated = await prisma.$transaction(async (tx) => {
      await tx.roomParticipant.updateMany({
        where: { roomId },
        data: { role: 'PARTICIPANT' },
      });

      await tx.roomParticipant.update({
        where: { roomId_userId: { roomId, userId: newOwnerId } },
        data: { role: 'HOST' },
      });

      return tx.room.update({
        where: { id: roomId },
        data: { ownerId: newOwnerId },
      });
    });

    return toRoomDTO(updated);
  }

  async updateSettings(
    roomId: string,
    settings: Partial<{
      name: string;
      privacy: RoomPrivacy;
      queueMode: QueueMode;
      voteSkipThreshold: number;
      maxParticipants: number;
      allowParticipantControl: boolean;
      allowParticipantQueue: boolean;
    }>,
  ): Promise<RoomDTO> {
    const room = await prisma.room.update({
      where: { id: roomId },
      data: settings,
    });
    return toRoomDTO(room);
  }

  async closeRoom(roomId: string): Promise<void> {
    await prisma.room.update({
      where: { id: roomId },
      data: { isClosed: true },
    });
  }

  async getPlaybackState(roomId: string): Promise<{
    state: PlaybackStateDTO;
    lastTurnUserId: string | null;
  } | null> {
    const row = await prisma.playbackState.findUnique({
      where: { roomId },
      include: { currentTrack: true },
    });
    if (!row) return null;

    const currentTrack = row.currentTrack ? toTrackDTO(row.currentTrack) : null;
    return {
      state: {
        roomId: row.roomId,
        currentTrackId: row.currentTrackId,
        currentTrack,
        isPlaying: row.isPlaying,
        positionMs: row.positionMs,
        startedAtServerTime: Number(row.startedAtServerTime),
        durationMs: currentTrack?.durationMs ?? null,
        stateVersion: row.stateVersion,
        updatedAt: row.updatedAt.getTime(),
        serverNow: Date.now(),
      },
      lastTurnUserId: row.lastTurnUserId,
    };
  }

  async savePlaybackState(state: PlaybackStateDTO, lastTurnUserId?: string | null): Promise<void> {
    await prisma.playbackState.upsert({
      where: { roomId: state.roomId },
      update: {
        currentTrackId: state.currentTrackId,
        isPlaying: state.isPlaying,
        positionMs: state.positionMs,
        startedAtServerTime: BigInt(Math.round(state.startedAtServerTime)),
        stateVersion: state.stateVersion,
        ...(lastTurnUserId !== undefined ? { lastTurnUserId } : {}),
      },
      create: {
        roomId: state.roomId,
        currentTrackId: state.currentTrackId,
        isPlaying: state.isPlaying,
        positionMs: state.positionMs,
        startedAtServerTime: BigInt(Math.round(state.startedAtServerTime)),
        stateVersion: state.stateVersion,
        lastTurnUserId: lastTurnUserId ?? null,
      },
    });
  }

  async listQueuedItems(roomId: string): Promise<QueueItemDTO[]> {
    const rows = await prisma.queueItem.findMany({
      where: { roomId, status: 'QUEUED' },
      include: {
        track: true,
        addedBy: { select: { displayName: true } },
      },
      orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
    });

    return rows.map((row) => ({
      id: row.id,
      roomId: row.roomId,
      track: toTrackDTO(row.track),
      addedById: row.addedById,
      addedByName: row.addedBy.displayName,
      position: row.position,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  async listPlayedItems(roomId: string): Promise<QueueItemDTO[]> {
    const rows = await prisma.queueItem.findMany({
      where: { roomId, status: 'PLAYED' },
      include: {
        track: true,
        addedBy: { select: { displayName: true } },
      },
      orderBy: [{ createdAt: 'asc' }],
    });

    return rows
      .sort((a, b) => {
        const aTime = (a as { updatedAt?: Date }).updatedAt?.getTime() ?? a.createdAt.getTime();
        const bTime = (b as { updatedAt?: Date }).updatedAt?.getTime() ?? b.createdAt.getTime();
        return aTime - bTime;
      })
      .map((row, idx) => ({
        id: row.id,
        roomId: row.roomId,
        track: toTrackDTO(row.track),
        addedById: row.addedById,
        addedByName: row.addedBy.displayName,
        position: idx,
        createdAt: row.createdAt.toISOString(),
      }));
  }

  async listRecentMessages(roomId: string, limit = 50): Promise<ChatMessageDTO[]> {
    const rows = await prisma.chatMessage.findMany({
      where: { roomId },
      include: { sender: { select: { displayName: true, avatarUrl: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return rows.reverse().map((row) => ({
      id: row.id,
      roomId: row.roomId,
      senderId: row.senderId,
      senderName: row.sender.displayName,
      senderAvatarUrl: row.sender.avatarUrl,
      message: row.message,
      type: row.type,
      sticker: parseStickerMessage(row.message),
      createdAt: row.createdAt.toISOString(),
    }));
  }
}

export const roomRepository = new RoomRepository();
