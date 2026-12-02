import {
  roomJoinPayloadSchema,
  roomLeavePayloadSchema,
} from '@listen-together/shared';
import { roomRepository } from '../../modules/rooms/room.repository.js';
import { roomService } from '../../modules/rooms/room.service.js';
import { syncService } from '../../modules/sync/sync.service.js';
import { parsePayload, respondErr, respondOk, type TypedSocket } from '../helpers.js';
import type { TypedSocketServer } from '../socketRef.js';

export function registerRoomHandlers(io: TypedSocketServer, socket: TypedSocket): void {
  const userId = socket.data.user.sub;

  socket.on('room:join', async (raw, ack) => {
    try {
      const { roomId, inviteCode } = parsePayload(roomJoinPayloadSchema, raw);
      const { room } = await roomService.joinRoomById(roomId, userId, inviteCode);

      const participant = await roomRepository.setParticipantConnected(room.id, userId, true);
      await socket.join(room.id);
      socket.data.joinedRooms.add(room.id);

      const snapshot = await syncService.getRoomSnapshot(room.id);

      if (participant) {
        socket.to(room.id).emit('room:participantJoined', {
          roomId: room.id,
          participant,
          participants: snapshot.participants,
        });
      }

      socket.emit('room:state', snapshot);
      respondOk(ack, snapshot);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('room:leave', async (raw, ack) => {
    try {
      const { roomId } = parsePayload(roomLeavePayloadSchema, raw);
      socket.data.joinedRooms.delete(roomId);
      await socket.leave(roomId);

      const { newOwnerId, participants } = await roomService.leaveRoom(roomId, userId);

      io.to(roomId).emit('room:participantLeft', {
        roomId,
        userId,
        newOwnerId,
        participants,
      });

      respondOk(ack, { left: true });
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('disconnect', async () => {
    const rooms = Array.from(socket.data.joinedRooms);
    for (const roomId of rooms) {
      try {
        const roomSockets = await io.in(roomId).fetchSockets();
        const stillConnected = roomSockets.some((s) => s.data.user?.sub === userId);
        if (!stillConnected) {
          await roomRepository.setParticipantConnected(roomId, userId, false);
          const participants = await roomRepository.listParticipants(roomId);
          io.to(roomId).emit('room:participantLeft', {
            roomId,
            userId,
            participants,
          });
        }
      } catch {
        // Room may have been closed or deleted; ignore cleanup errors on disconnect.
      }
    }
    socket.data.joinedRooms.clear();
  });
}
