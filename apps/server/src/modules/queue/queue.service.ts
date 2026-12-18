import {
  canAddToQueue,
  canRemoveQueueItem,
  canReorderQueue,
  orderQueueItems,
  type MusicProviderType,
  type QueueItemDTO,
  type QueueMode,
  type TrackDTO,
} from '@listen-together/shared';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../utils/errors.js';
import { mediaService } from '../music/media.service.js';
import { musicService } from '../music/music.service.js';
import { roomRepository } from '../rooms/room.repository.js';
import { roomService } from '../rooms/room.service.js';

export class QueueService {
  async getQueue(roomId: string): Promise<QueueItemDTO[]> {
    return roomRepository.listQueuedItems(roomId);
  }

  async addTrack(
    roomId: string,
    userId: string,
    trackInput: {
      provider: MusicProviderType;
      providerTrackId: string;
      title: string;
      artist: string;
      artworkUrl?: string | null;
      durationMs?: number | null;
      isEmbeddable?: boolean;
    },
    lastTurnUserId: string | null,
  ): Promise<{ track: TrackDTO; queue: QueueItemDTO[] }> {
    const { room, participant } = await roomService.requireRoomAccess(roomId, userId);

    if (!canAddToQueue(participant.role, room)) {
      throw new AppError(403, 'FORBIDDEN', 'Host has restricted queue additions');
    }

    if (trackInput.isEmbeddable === false) {
      throw new AppError(400, 'TRACK_NOT_EMBEDDABLE', 'This track cannot be embedded');
    }

    if (trackInput.provider === 'UPLOAD') {
      await mediaService.assertCanAddMediaToRoom(roomId, userId, trackInput.providerTrackId);
    }

    const track = await musicService.upsertTrack(trackInput);

    const existing = await roomRepository.listQueuedItems(roomId);
    const nextPos = existing.length;

    await prisma.queueItem.create({
      data: {
        roomId,
        trackId: track.id,
        addedById: userId,
        position: nextPos,
        status: 'QUEUED',
      },
    });

    const queue = await this.rebalanceQueueForMode(roomId, room.queueMode, lastTurnUserId);
    return { track, queue };
  }

  async removeItem(roomId: string, userId: string, queueItemId: string): Promise<QueueItemDTO[]> {
    const { room, participant } = await roomService.requireRoomAccess(roomId, userId);

    const item = await prisma.queueItem.findFirst({
      where: { id: queueItemId, roomId, status: 'QUEUED' },
    });

    if (!item) {
      throw new AppError(404, 'NOT_FOUND', 'Queue item not found');
    }

    if (!canRemoveQueueItem(participant.role, userId, item.addedById, room)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to remove this track');
    }

    await prisma.queueItem.update({
      where: { id: item.id },
      data: { status: 'REMOVED' },
    });

    return this.rebalanceQueueForMode(roomId, room.queueMode);
  }

  async adminRemoveItem(roomId: string, queueItemId: string): Promise<QueueItemDTO[]> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }

    const item = await prisma.queueItem.findFirst({
      where: { id: queueItemId, roomId, status: 'QUEUED' },
    });
    if (!item) {
      throw new AppError(404, 'NOT_FOUND', 'Queue item not found');
    }

    await prisma.queueItem.update({
      where: { id: item.id },
      data: { status: 'REMOVED' },
    });

    return this.rebalanceQueueForMode(roomId, room.queueMode);
  }

  async reorderItem(
    roomId: string,
    userId: string,
    queueItemId: string,
    targetIndex: number,
  ): Promise<QueueItemDTO[]> {
    const { room, participant } = await roomService.requireRoomAccess(roomId, userId);

    if (!canReorderQueue(participant.role, room)) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have permission to reorder the queue');
    }

    const items = await roomRepository.listQueuedItems(roomId);
    const currentIndex = items.findIndex((i) => i.id === queueItemId);
    if (currentIndex === -1) {
      throw new AppError(404, 'NOT_FOUND', 'Queue item not found');
    }

    const clampedTarget = Math.max(0, Math.min(targetIndex, items.length - 1));
    const reordered = [...items];
    const [moved] = reordered.splice(currentIndex, 1);
    if (moved) {
      reordered.splice(clampedTarget, 0, moved);
    }

    await this.persistPositions(reordered);
    return reordered.map((item, idx) => ({ ...item, position: idx }));
  }

  async popNextTrack(
    roomId: string,
    queueMode: QueueMode,
    lastTurnUserId: string | null,
  ): Promise<{
    nextTrack: TrackDTO | null;
    nextAddedById: string | null;
    queue: QueueItemDTO[];
  }> {
    const items = await roomRepository.listQueuedItems(roomId);
    const ordered = orderQueueItems(items, queueMode, lastTurnUserId);
    const head = ordered[0];

    if (!head) {
      await prisma.queueItem.updateMany({
        where: { roomId, status: 'PLAYING' },
        data: { status: 'PLAYED' },
      });
      return { nextTrack: null, nextAddedById: null, queue: [] };
    }

    await prisma.$transaction(async (tx) => {
      await tx.queueItem.updateMany({
        where: { roomId, status: 'PLAYING' },
        data: { status: 'PLAYED' },
      });

      await tx.queueItem.update({
        where: { id: head.id },
        data: { status: 'PLAYING' },
      });
    });

    const remaining = ordered.slice(1).map((item, idx) => ({ ...item, position: idx }));
    await this.persistPositions(remaining);

    return {
      nextTrack: head.track,
      nextAddedById: head.addedById,
      queue: remaining,
    };
  }

  async stepBackToPreviousTrack(roomId: string): Promise<{
    previousTrack: TrackDTO | null;
    previousAddedById: string | null;
    queue: QueueItemDTO[];
  }> {
    const played = await roomRepository.listPlayedItems(roomId);
    const lastPlayed = played[played.length - 1];
    if (!lastPlayed) {
      const queue = await roomRepository.listQueuedItems(roomId);
      return { previousTrack: null, previousAddedById: null, queue };
    }

    const currentQueued = await roomRepository.listQueuedItems(roomId);

    await prisma.$transaction(async (tx) => {
      for (let idx = 0; idx < currentQueued.length; idx += 1) {
        await tx.queueItem.update({
          where: { id: currentQueued[idx]!.id },
          data: { position: idx + 1 },
        });
      }

      await tx.queueItem.updateMany({
        where: { roomId, status: 'PLAYING' },
        data: { status: 'QUEUED', position: 0 },
      });

      await tx.queueItem.update({
        where: { id: lastPlayed.id },
        data: { status: 'PLAYING' },
      });
    });

    const queue = await roomRepository.listQueuedItems(roomId);
    await this.persistPositions(queue);

    return {
      previousTrack: lastPlayed.track,
      previousAddedById: lastPlayed.addedById,
      queue: queue.map((item, idx) => ({ ...item, position: idx })),
    };
  }

  async rebalanceQueueForMode(
    roomId: string,
    mode: QueueMode,
    lastTurnUserId: string | null = null,
  ): Promise<QueueItemDTO[]> {
    const items = await roomRepository.listQueuedItems(roomId);
    const ordered = orderQueueItems(items, mode, lastTurnUserId);
    await this.persistPositions(ordered);
    return ordered;
  }

  private async persistPositions(items: QueueItemDTO[]): Promise<void> {
    if (items.length === 0) return;
    await prisma.$transaction(
      items.map((item, idx) =>
        prisma.queueItem.update({
          where: { id: item.id },
          data: { position: idx },
        }),
      ),
    );
  }
}

export const queueService = new QueueService();
