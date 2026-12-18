import type {
  PlaylistPlaybackPermission,
  RoomDTO,
  RoomParticipantDTO,
  RoomPrivacy,
  QueueMode,
} from '@listen-together/shared';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../utils/errors.js';
import { playlistService } from '../playlists/playlist.service.js';
import { normalizeInviteCode, roomRepository } from './room.repository.js';

export class RoomService {
  buildInviteLink(inviteCode: string): string {
    const base = env.PUBLIC_APP_URL.replace(/\/$/, '');
    return `${base}/join/${inviteCode}`;
  }

  private async assertUniqueRoomDisplayName(roomId: string, userId: string): Promise<void> {
    const [joiningUser, participants] = await Promise.all([
      prisma.user.findUnique({ where: { id: userId } }),
      roomRepository.listParticipants(roomId),
    ]);

    if (!joiningUser) return;
    const normalized = joiningUser.displayName.trim().toLowerCase();
    const conflict = participants.find(
      (p) => p.userId !== userId && p.displayName.trim().toLowerCase() === normalized,
    );

    if (conflict) {
      throw new AppError(
        409,
        'NAME_TAKEN',
        `The name "${joiningUser.displayName}" is already taken in this room. Please choose a unique name.`,
      );
    }
  }

  async createRoom(
    ownerId: string,
    input: {
      name: string;
      privacy: RoomPrivacy;
      queueMode: QueueMode;
      voteSkipThreshold: number;
      maxParticipants?: number;
      allowParticipantControl: boolean;
      allowParticipantQueue: boolean;
      sourcePlaylistId?: string | null;
    },
  ): Promise<{ room: RoomDTO; inviteLink: string }> {
    const sourcePlaylistId = input.sourcePlaylistId ?? null;
    let effectiveQueueMode = input.queueMode;
    let effectiveAllowControl = input.allowParticipantControl;
    let effectiveAllowQueue = input.allowParticipantQueue;

    if (sourcePlaylistId) {
      const playlist = await playlistService.getOwnedPlaylist(ownerId, sourcePlaylistId);
      if (playlist.playbackPermission === 'HOST_ONLY') {
        effectiveQueueMode = 'HOST_ONLY';
        effectiveAllowControl = false;
        effectiveAllowQueue = false;
      }
    }

    const isHostOnly = effectiveQueueMode === 'HOST_ONLY';
    const room = await roomRepository.createRoom({
      name: input.name,
      ownerId,
      sourcePlaylistId,
      privacy: input.privacy,
      queueMode: effectiveQueueMode,
      voteSkipThreshold: input.voteSkipThreshold,
      maxParticipants: input.maxParticipants ?? 10,
      allowParticipantControl: isHostOnly ? false : effectiveAllowControl,
      allowParticipantQueue: isHostOnly ? false : effectiveAllowQueue,
    });

    return {
      room,
      inviteLink: this.buildInviteLink(room.inviteCode),
    };
  }

  async syncPlaylistPermissionToActiveRooms(
    playlistId: string,
    ownerId: string,
    playbackPermission: PlaylistPlaybackPermission,
  ): Promise<RoomDTO[]> {
    const activeRooms = await roomRepository.findActiveRoomsBySourcePlaylist(playlistId, ownerId);
    if (activeRooms.length === 0) return [];

    const updatedRooms: RoomDTO[] = [];
    for (const room of activeRooms) {
      const nextSettings =
        playbackPermission === 'HOST_ONLY'
          ? {
              queueMode: 'HOST_ONLY' as QueueMode,
              allowParticipantControl: false,
              allowParticipantQueue: false,
            }
          : {
              queueMode: (room.queueMode === 'HOST_ONLY' ? 'FCFS' : room.queueMode) as QueueMode,
              allowParticipantControl: true,
              allowParticipantQueue: true,
            };

      const updated = await roomRepository.updateSettings(room.id, nextSettings);
      updatedRooms.push(updated);
    }

    return updatedRooms;
  }

  private async assertRoomCapacity(room: RoomDTO, userId: string): Promise<void> {
    const existing = await roomRepository.getParticipant(room.id, userId);
    if (existing) return;

    const participants = await roomRepository.listParticipants(room.id);
    if (participants.length >= room.maxParticipants) {
      throw new AppError(
        409,
        'ROOM_FULL',
        `This room is full (${participants.length}/${room.maxParticipants} people). Ask the host to increase the room capacity.`,
      );
    }
  }

  async joinRoomByCode(
    userId: string,
    inviteCode: string,
  ): Promise<{ room: RoomDTO; participant: RoomParticipantDTO }> {
    const room = await roomRepository.findByInviteCode(inviteCode);
    if (!room) {
      throw new AppError(404, 'INVALID_INVITE_CODE', 'No active room found for that invite code');
    }
    if (room.isClosed) {
      throw new AppError(410, 'ROOM_CLOSED', 'This listening room has been closed by the host');
    }

    await this.assertRoomCapacity(room, userId);
    await this.assertUniqueRoomDisplayName(room.id, userId);

    const role = room.ownerId === userId ? 'HOST' : 'PARTICIPANT';
    const participant = await roomRepository.upsertParticipant(room.id, userId, role, false);

    return { room, participant };
  }

  async joinRoomById(
    roomId: string,
    userId: string,
    inviteCode?: string,
  ): Promise<{ room: RoomDTO; participant: RoomParticipantDTO }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }
    if (room.isClosed) {
      throw new AppError(410, 'ROOM_CLOSED', 'This listening room has been closed by the host');
    }

    const existing = await roomRepository.getParticipant(roomId, userId);

    if (!existing && room.privacy === 'PRIVATE') {
      if (!inviteCode || normalizeInviteCode(inviteCode) !== room.inviteCode) {
        throw new AppError(
          403,
          'INVALID_INVITE_CODE',
          'A valid invite code is required to join this private room',
        );
      }
    }

    if (!existing) {
      await this.assertRoomCapacity(room, userId);
    }
    await this.assertUniqueRoomDisplayName(roomId, userId);

    const role = room.ownerId === userId ? 'HOST' : (existing?.role ?? 'PARTICIPANT');
    const participant = await roomRepository.upsertParticipant(
      roomId,
      userId,
      role,
      existing?.isConnected ?? false,
    );

    return { room, participant };
  }

  async requireRoomAccess(roomId: string, userId: string): Promise<{
    room: RoomDTO;
    participant: RoomParticipantDTO;
  }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }
    if (room.isClosed) {
      throw new AppError(410, 'ROOM_CLOSED', 'This listening room has been closed');
    }

    const participant = await roomRepository.getParticipant(roomId, userId);
    if (!participant) {
      throw new AppError(403, 'FORBIDDEN', 'You must join this room before accessing it');
    }

    return { room, participant };
  }

  async updateSettings(
    roomId: string,
    userId: string,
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
    const { room, participant } = await this.requireRoomAccess(roomId, userId);
    if (participant.role !== 'HOST' && room.ownerId !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'Only the room host can update room settings');
    }

    if (settings.maxParticipants !== undefined) {
      const participants = await roomRepository.listParticipants(roomId);
      if (settings.maxParticipants < participants.length) {
        throw new AppError(
          400,
          'INVALID_INPUT',
          `Cannot set room limit to ${settings.maxParticipants} while ${participants.length} listeners are already in the room.`,
        );
      }
    }

    const nextSettings =
      settings.queueMode === 'HOST_ONLY'
        ? {
            ...settings,
            allowParticipantControl: false,
            allowParticipantQueue: false,
          }
        : settings;

    return roomRepository.updateSettings(roomId, nextSettings);
  }

  async leaveRoom(
    roomId: string,
    userId: string,
  ): Promise<{ newOwnerId?: string; participants: RoomParticipantDTO[] }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }

    await roomRepository.removeParticipant(roomId, userId);
    let participants = await roomRepository.listParticipants(roomId);
    let newOwnerId: string | undefined;

    if (room.ownerId === userId && participants.length > 0) {
      // Promote earliest connected participant, or earliest remaining participant.
      const nextHost =
        participants.find((p) => p.isConnected) ?? participants[0];
      if (nextHost) {
        await roomRepository.transferOwnership(roomId, nextHost.userId);
        newOwnerId = nextHost.userId;
        participants = await roomRepository.listParticipants(roomId);
      }
    }

    return { newOwnerId, participants };
  }

  async closeRoom(roomId: string, userId: string): Promise<void> {
    const { room, participant } = await this.requireRoomAccess(roomId, userId);
    if (participant.role !== 'HOST' && room.ownerId !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'Only the room host can close the room');
    }
    await roomRepository.closeRoom(roomId);
  }
}

export const roomService = new RoomService();
