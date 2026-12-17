import { randomUUID } from 'node:crypto';
import {
  parseStickerMessage,
  serializeStickerMessage,
  type ChatMessageDTO,
  type ChatReactionBroadcast,
  type GiphyStickerDTO,
} from '@listen-together/shared';
import { prisma } from '../../db/prisma.js';
import { roomService } from '../rooms/room.service.js';

export class ChatService {
  async sendMessage(
    roomId: string,
    userId: string,
    message: string,
  ): Promise<ChatMessageDTO> {
    await roomService.requireRoomAccess(roomId, userId);

    const created = await prisma.chatMessage.create({
      data: {
        roomId,
        senderId: userId,
        message,
        type: 'TEXT',
      },
      include: {
        sender: { select: { displayName: true, avatarUrl: true } },
      },
    });

    return {
      id: created.id,
      roomId: created.roomId,
      senderId: created.senderId,
      senderName: created.sender.displayName,
      senderAvatarUrl: created.sender.avatarUrl,
      message: created.message,
      type: created.type,
      sticker: parseStickerMessage(created.message),
      createdAt: created.createdAt.toISOString(),
    };
  }

  async sendSticker(
    roomId: string,
    userId: string,
    sticker: GiphyStickerDTO,
  ): Promise<ChatMessageDTO> {
    await roomService.requireRoomAccess(roomId, userId);

    const serialized = serializeStickerMessage({
      id: sticker.id,
      title: sticker.title,
      url: sticker.url,
    });

    const created = await prisma.chatMessage.create({
      data: {
        roomId,
        senderId: userId,
        message: serialized,
        type: 'TEXT',
      },
      include: {
        sender: { select: { displayName: true, avatarUrl: true } },
      },
    });

    return {
      id: created.id,
      roomId: created.roomId,
      senderId: created.senderId,
      senderName: created.sender.displayName,
      senderAvatarUrl: created.sender.avatarUrl,
      message: created.message,
      type: created.type,
      sticker: parseStickerMessage(created.message) ?? sticker,
      createdAt: created.createdAt.toISOString(),
    };
  }

  async createReaction(
    roomId: string,
    userId: string,
    emoji: string,
  ): Promise<ChatReactionBroadcast> {
    const { participant } = await roomService.requireRoomAccess(roomId, userId);

    return {
      id: randomUUID(),
      roomId,
      senderId: userId,
      senderName: participant.displayName,
      emoji,
      createdAt: new Date().toISOString(),
    };
  }
}

export const chatService = new ChatService();
