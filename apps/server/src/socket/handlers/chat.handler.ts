import {
  chatReactionPayloadSchema,
  chatSendPayloadSchema,
  chatSendStickerPayloadSchema,
} from '@listen-together/shared';
import { chatService } from '../../modules/chat/chat.service.js';
import {
  checkSocketRateLimit,
  parsePayload,
  respondErr,
  respondOk,
  type TypedSocket,
} from '../helpers.js';
import type { TypedSocketServer } from '../socketRef.js';

export function registerChatHandlers(io: TypedSocketServer, socket: TypedSocket): void {
  const userId = socket.data.user.sub;

  socket.on('chat:send', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket, 25, 10_000);
      const { roomId, message } = parsePayload(chatSendPayloadSchema, raw);
      const created = await chatService.sendMessage(roomId, userId, message);

      io.to(roomId).emit('chat:message', created);
      respondOk(ack, created);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('chat:sendSticker', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket, 25, 10_000);
      const { roomId, sticker } = parsePayload(chatSendStickerPayloadSchema, raw);
      const created = await chatService.sendSticker(roomId, userId, sticker);

      io.to(roomId).emit('chat:message', created);
      respondOk(ack, created);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });

  socket.on('chat:reaction', async (raw, ack) => {
    try {
      checkSocketRateLimit(socket, 30, 10_000);
      const { roomId, emoji } = parsePayload(chatReactionPayloadSchema, raw);
      const reaction = await chatService.createReaction(roomId, userId, emoji);

      io.to(roomId).emit('chat:reaction', reaction);
      respondOk(ack, reaction);
    } catch (err) {
      respondErr(socket, ack, err);
    }
  });
}
