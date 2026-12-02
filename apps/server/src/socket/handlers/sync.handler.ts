import {
  syncPingPayloadSchema,
  syncRequestPayloadSchema,
} from '@listen-together/shared';
import { roomService } from '../../modules/rooms/room.service.js';
import { syncService } from '../../modules/sync/sync.service.js';
import { parsePayload, respondErr, respondOk, type TypedSocket } from '../helpers.js';

export function registerSyncHandlers(socket: TypedSocket): void {
  const userId = socket.data.user.sub;

  socket.on('sync:ping', (raw, ack) => {
    const serverReceiveTime = Date.now();
    const parsed = syncPingPayloadSchema.safeParse(raw);
    if (!parsed.success || !ack) return;
    ack({
      clientSendTime: parsed.data.clientSendTime,
      serverReceiveTime,
      serverSendTime: Date.now(),
    });
  });

  socket.on('sync:request', async (raw, ack) => {
    try {
      const { roomId } = parsePayload(syncRequestPayloadSchema, raw);
      await roomService.requireRoomAccess(roomId, userId);
      const state = await syncService.getPlaybackState(roomId);
      socket.emit('sync:response', state);
      respondOk(ack, state);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });
}
