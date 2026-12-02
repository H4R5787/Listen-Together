import type {
  RoomDTO,
  RoomParticipantDTO,
  RoomPrivacy,
  QueueMode,
} from '@listen-together/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { normalizeInviteCode, roomRepository } from './room.repository.js';

export class RoomService {
  buildInviteLink(inviteCode: string): string {
    const base = env.PUBLIC_APP_URL.replace(/\/$/, '');
    return `${base}/join/${inviteCode}`;
  }

  async createRoom(
    ownerId: string,
    input: {
      name: string;
      privacy: RoomPrivacy;
      queueMode: QueueMode;
      voteSkipThreshold: number;
      allowParticipantControl: boolean;
      allowParticipantQueue: boolean;
    },
  ): Promise<{ room: RoomDTO; inviteLink: string }> {
    const room = await roomRepository.createRoom({
      name: input.name,
      ownerId,
      privacy: input.privacy,
      queueMode: input.queueMode,
      voteSkipThreshold: input.voteSkipThreshold,
      allowParticipantControl: input.allowParticipantControl,
      allowParticipantQueue: input.allowParticipantQueue,
    });

    return {
      room,
      inviteLink: this.buildInviteLink(room.inviteCode),
    };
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
      allowParticipantControl: boolean;
      allowParticipantQueue: boolean;
    }>,
  ): Promise<RoomDTO> {
    const { room, participant } = await this.requireRoomAccess(roomId, userId);
    if (participant.role !== 'HOST' && room.ownerId !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'Only the room host can update room settings');
    }

    return roomRepository.updateSettings(roomId, settings);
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
