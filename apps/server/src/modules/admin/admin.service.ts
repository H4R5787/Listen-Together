import type {
  AdminDashboardDTO,
  AdminRoomDetailDTO,
  AdminRoomSummaryDTO,
  AdminUserSummaryDTO,
  ChatMessageDTO,
  QueueMode,
  RoomDTO,
  RoomPrivacy,
  UserDTO,
} from '@listen-together/shared';
import { isUsingPostgres, prisma } from '../../db/prisma.js';
import { signGuestToken } from '../../middleware/auth.js';
import { getIO } from '../../socket/socketRef.js';
import { AppError } from '../../utils/errors.js';
import { toUserDTO } from '../auth/auth.service.js';
import { mediaService } from '../music/media.service.js';
import { queueService } from '../queue/queue.service.js';
import { roomRepository } from '../rooms/room.repository.js';
import { roomService } from '../rooms/room.service.js';
import { syncService } from '../sync/sync.service.js';

export class AdminService {
  private adminListenerUserIds = new Map<string, string>();

  private async ensureAdminUser(adminUsername: string): Promise<UserDTO> {
    const key = adminUsername.trim().toLowerCase() || 'admin';
    const existingId = this.adminListenerUserIds.get(key);
    if (existingId) {
      const existing = await prisma.user.findUnique({ where: { id: existingId } });
      if (existing) {
        return toUserDTO(existing);
      }
    }

    const displayName = `Admin (${key})`.slice(0, 32);
    const created = await prisma.user.create({
      data: {
        displayName,
        avatarUrl: null,
        isGuest: false,
      },
    });
    this.adminListenerUserIds.set(key, created.id);
    return toUserDTO(created);
  }

  async getDashboard(): Promise<AdminDashboardDTO> {
    const [users, rooms, participants, queueItems, chatMessages, playbackStates] = await Promise.all([
      prisma.user.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.room.findMany({ orderBy: { createdAt: 'desc' } }),
      prisma.roomParticipant.findMany({
        include: { user: { select: { displayName: true, avatarUrl: true } } },
        orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
      }),
      prisma.queueItem.findMany({
        include: {
          track: true,
          addedBy: { select: { displayName: true } },
        },
      }),
      prisma.chatMessage.findMany({
        include: { sender: { select: { displayName: true, avatarUrl: true } } },
      }),
      prisma.playbackState.findMany({
        include: { currentTrack: true },
      }),
    ]);

    const io = getIO();
    const liveSocketUserIds = new Set<string>();
    let liveSockets = 0;
    if (io) {
      for (const sock of io.of('/').sockets.values()) {
        liveSockets += 1;
        const uid = sock.data?.user?.sub;
        if (uid) liveSocketUserIds.add(uid);
      }
    }

    const userMap = new Map(users.map((u) => [u.id, u]));
    const playbackMap = new Map(playbackStates.map((p) => [p.roomId, p]));
    const mediaRecords = mediaService.listMediaRecords();
    const mediaStats = mediaService.getUsageStats();

    const participantsByRoom = new Map<string, typeof participants>();
    for (const p of participants) {
      const list = participantsByRoom.get(p.roomId) ?? [];
      list.push(p);
      participantsByRoom.set(p.roomId, list);
    }

    const queueByRoom = new Map<string, { queued: number; played: number }>();
    const tracksAddedByUser = new Map<string, number>();
    let tracksQueued = 0;
    let tracksPlayed = 0;

    for (const item of queueItems) {
      if (item.status !== 'REMOVED') {
        tracksAddedByUser.set(item.addedById, (tracksAddedByUser.get(item.addedById) ?? 0) + 1);
      }
      const counts = queueByRoom.get(item.roomId) ?? { queued: 0, played: 0 };
      if (item.status === 'QUEUED') {
        counts.queued += 1;
        tracksQueued += 1;
      } else if (item.status === 'PLAYED' || item.status === 'PLAYING') {
        counts.played += 1;
        tracksPlayed += 1;
      }
      queueByRoom.set(item.roomId, counts);
    }

    const chatByRoom = new Map<string, number>();
    const chatByUser = new Map<string, number>();
    for (const msg of chatMessages) {
      chatByRoom.set(msg.roomId, (chatByRoom.get(msg.roomId) ?? 0) + 1);
      chatByUser.set(msg.senderId, (chatByUser.get(msg.senderId) ?? 0) + 1);
    }

    const mediaByRoom = new Map<string, { count: number; bytes: number }>();
    for (const rec of mediaRecords) {
      if (!rec.roomId) continue;
      const entry = mediaByRoom.get(rec.roomId) ?? { count: 0, bytes: 0 };
      entry.count += 1;
      entry.bytes += rec.sizeBytes;
      mediaByRoom.set(rec.roomId, entry);
    }

    const activeRoomSet = new Set(rooms.filter((r) => !r.isClosed).map((r) => r.id));
    const roomNameById = new Map(rooms.map((r) => [r.id, r.name]));

    const adminRooms: AdminRoomSummaryDTO[] = rooms.map((room) => {
      const roomParticipants = participantsByRoom.get(room.id) ?? [];
      const hostParticipant =
        roomParticipants.find((p) => p.role === 'HOST') ??
        roomParticipants.find((p) => p.userId === room.ownerId);
      const ownerRecord = userMap.get(room.ownerId);

      const hostName = hostParticipant?.user?.displayName ?? ownerRecord?.displayName ?? 'Host';
      const hostConnected = Boolean(hostParticipant?.isConnected);
      const connectedCount = roomParticipants.filter((p) => p.isConnected).length;
      const playback = playbackMap.get(room.id);
      const qStats = queueByRoom.get(room.id) ?? { queued: 0, played: 0 };
      const mStats = mediaByRoom.get(room.id) ?? { count: 0, bytes: 0 };

      return {
        id: room.id,
        name: room.name,
        inviteCode: room.inviteCode,
        privacy: room.privacy,
        queueMode: room.queueMode,
        maxParticipants: room.maxParticipants,
        isClosed: room.isClosed,
        createdAt: room.createdAt.toISOString(),
        hostId: room.ownerId,
        hostName,
        hostConnected,
        connectedCount,
        participantCount: roomParticipants.length,
        isPlaying: Boolean(playback?.isPlaying && !room.isClosed),
        currentTrackTitle: playback?.currentTrack?.title ?? null,
        currentTrackProvider: playback?.currentTrack?.provider ?? null,
        queuedCount: qStats.queued,
        playedCount: qStats.played,
        chatMessageCount: chatByRoom.get(room.id) ?? 0,
        uploadedFilesCount: mStats.count,
        uploadedBytes: mStats.bytes,
        participants: roomParticipants.map((p) => ({
          id: p.id,
          userId: p.userId,
          displayName: p.user?.displayName ?? userMap.get(p.userId)?.displayName ?? 'Listener',
          role: p.role,
          isConnected: p.isConnected,
          joinedAt: p.joinedAt.toISOString(),
          lastSeenAt: p.lastSeenAt.toISOString(),
        })),
      };
    });

    const activeHostIds = new Set<string>();
    const connectedHostIds = new Set<string>();
    let connectedPeople = 0;
    let totalParticipantsInActiveRooms = 0;
    let playingRooms = 0;
    let activeRooms = 0;
    let closedRooms = 0;

    for (const r of adminRooms) {
      if (r.isClosed) {
        closedRooms += 1;
      } else {
        activeRooms += 1;
        activeHostIds.add(r.hostId);
        if (r.hostConnected) {
          connectedHostIds.add(r.hostId);
        }
        connectedPeople += r.connectedCount;
        totalParticipantsInActiveRooms += r.participantCount;
        if (r.isPlaying) {
          playingRooms += 1;
        }
      }
    }

    const adminUsers: AdminUserSummaryDTO[] = users.map((u) => {
      const userParticipations = participants.filter(
        (p) => p.userId === u.id && activeRoomSet.has(p.roomId),
      );
      const hostedActiveRooms = rooms.filter((r) => !r.isClosed && r.ownerId === u.id);
      const isConnectedInRoom = userParticipations.some((p) => p.isConnected);
      const isConnected = isConnectedInRoom || liveSocketUserIds.has(u.id);
      const roomNames = Array.from(
        new Set(
          userParticipations
            .map((p) => roomNameById.get(p.roomId))
            .filter((n): n is string => Boolean(n)),
        ),
      );

      return {
        id: u.id,
        displayName: u.displayName,
        isGuest: u.isGuest,
        isConnected,
        isHost: hostedActiveRooms.length > 0,
        activeRoomsCount: userParticipations.length,
        hostedRoomsCount: hostedActiveRooms.length,
        roomNames,
        tracksAddedCount: tracksAddedByUser.get(u.id) ?? 0,
        chatMessagesCount: chatByUser.get(u.id) ?? 0,
        createdAt: u.createdAt.toISOString(),
      };
    });

    return {
      overview: {
        activeRooms,
        closedRooms,
        totalRooms: rooms.length,
        playingRooms,
        activeHosts: activeHostIds.size,
        connectedHosts: connectedHostIds.size,
        connectedPeople,
        totalParticipantsInActiveRooms,
        liveSockets,
        totalUsers: users.length,
        tracksQueued,
        tracksPlayed,
        totalTracksHandled: tracksQueued + tracksPlayed,
        totalChatMessages: chatMessages.length,
        uploadedMediaCount: mediaStats.totalFiles,
        uploadedMediaBytes: mediaStats.totalBytes,
        serverUptimeSeconds: Math.floor(process.uptime()),
        memoryRssMb: Math.round(process.memoryUsage().rss / (1024 * 1024)),
        databaseMode: isUsingPostgres() ? 'postgres' : 'in-memory',
        generatedAt: new Date().toISOString(),
      },
      rooms: adminRooms,
      users: adminUsers,
    };
  }

  async getRoomDetail(roomId: string): Promise<AdminRoomDetailDTO> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }

    const [snapshot, ownerRecord] = await Promise.all([
      syncService.getRoomSnapshot(roomId),
      prisma.user.findUnique({ where: { id: room.ownerId } }),
    ]);

    const hostParticipant =
      snapshot.participants.find((p) => p.role === 'HOST') ??
      snapshot.participants.find((p) => p.userId === room.ownerId);

    const mediaFiles = mediaService
      .listMediaRecords()
      .filter((m) => m.roomId === roomId)
      .map((m) => ({
        fileId: m.fileId,
        originalName: `${m.title}.${m.ext}`,
        kind: m.kind,
        mimeType: m.mimeType,
        sizeBytes: m.sizeBytes,
        uploadedByUserId: m.uploadedById,
        createdAt: m.createdAt.toISOString(),
      }));

    return {
      room: snapshot.room,
      hostName: hostParticipant?.displayName ?? ownerRecord?.displayName ?? 'Host',
      hostConnected: Boolean(hostParticipant?.isConnected),
      participants: snapshot.participants.map((p) => ({
        id: p.id,
        userId: p.userId,
        displayName: p.displayName,
        role: p.role,
        isConnected: p.isConnected,
        joinedAt: p.joinedAt,
        lastSeenAt: p.lastSeenAt,
      })),
      playback: snapshot.playback,
      queue: snapshot.queue,
      playedTracks: snapshot.playedTracks ?? [],
      messages: snapshot.recentMessages,
      mediaFiles,
    };
  }

  async enterRoomAsAdmin(
    roomId: string,
    adminUsername: string,
  ): Promise<{ user: UserDTO; token: string; roomId: string }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }
    if (room.isClosed) {
      throw new AppError(410, 'ROOM_CLOSED', 'Cannot enter a closed room');
    }

    const user = await this.ensureAdminUser(adminUsername);
    const existing = await roomRepository.getParticipant(roomId, user.id);
    const role = room.ownerId === user.id ? 'HOST' : (existing?.role ?? 'PARTICIPANT');

    await roomRepository.upsertParticipant(
      roomId,
      user.id,
      role,
      existing?.isConnected ?? false,
    );

    const token = signGuestToken({
      sub: user.id,
      displayName: user.displayName,
      isGuest: user.isGuest,
    });

    return { user, token, roomId };
  }

  async removeParticipantAsAdmin(
    roomId: string,
    targetUserId: string,
  ): Promise<{ removed: boolean; newOwnerId?: string }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }

    const participant = await roomRepository.getParticipant(roomId, targetUserId);
    if (!participant) {
      throw new AppError(404, 'NOT_FOUND', 'Person is not in this room');
    }

    const { newOwnerId, participants } = await roomService.leaveRoom(roomId, targetUserId);

    const io = getIO();
    if (io) {
      const roomSockets = await io.in(roomId).fetchSockets();
      for (const s of roomSockets) {
        if (s.data.user?.sub === targetUserId) {
          s.emit('room:closed', {
            roomId,
            reason: 'You were removed from this room by an administrator.',
          });
          s.data.joinedRooms?.delete(roomId);
          await s.leave(roomId);
        }
      }

      io.to(roomId).emit('room:participantLeft', {
        roomId,
        userId: targetUserId,
        newOwnerId,
        participants,
      });
    }

    return { removed: true, newOwnerId };
  }

  async promoteParticipantToHost(roomId: string, targetUserId: string): Promise<{ room: RoomDTO }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }
    if (room.isClosed) {
      throw new AppError(410, 'ROOM_CLOSED', 'Room is already closed');
    }

    const participant = await roomRepository.getParticipant(roomId, targetUserId);
    if (!participant) {
      throw new AppError(404, 'NOT_FOUND', 'Person is not in this room');
    }

    const updatedRoom = await roomRepository.transferOwnership(roomId, targetUserId);
    const io = getIO();
    if (io) {
      const snapshot = await syncService.getRoomSnapshot(roomId);
      io.to(roomId).emit('room:state', snapshot);
      io.to(roomId).emit('room:settingsUpdated', { room: updatedRoom });
    }

    return { room: updatedRoom };
  }

  async updateRoomSettingsAsAdmin(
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
  ): Promise<{ room: RoomDTO }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }

    if (settings.maxParticipants !== undefined) {
      const participants = await roomRepository.listParticipants(roomId);
      if (settings.maxParticipants < participants.length) {
        throw new AppError(
          400,
          'INVALID_INPUT',
          `Cannot set room limit to ${settings.maxParticipants} while ${participants.length} people are already in the room.`,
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

    const updatedRoom = await roomRepository.updateSettings(roomId, nextSettings);
    const io = getIO();
    if (io) {
      io.to(roomId).emit('room:settingsUpdated', { room: updatedRoom });
    }

    return { room: updatedRoom };
  }

  async controlRoomPlayback(
    roomId: string,
    action: 'play' | 'pause' | 'skip' | 'previous',
  ): Promise<{ ok: boolean }> {
    const outcome = await syncService.adminPlaybackCommand(roomId, action);
    const io = getIO();
    if (io) {
      if (outcome.advanced) {
        io.to(roomId).emit('queue:updated', {
          roomId,
          queue: outcome.advanced.queue,
          playedTracks: outcome.advanced.playedTracks,
        });
        io.to(roomId).emit('playback:trackChanged', {
          roomId,
          previousTrackId: outcome.advanced.previousTrackId,
          currentTrack: outcome.advanced.currentTrack,
          playback: outcome.advanced.playback,
          voteSkip: outcome.advanced.voteSkip,
        });
      }
      io.to(roomId).emit('playback:state', outcome.state);
    }
    return { ok: true };
  }

  async removeQueueItemAsAdmin(roomId: string, queueItemId: string): Promise<{ removed: boolean }> {
    const queue = await queueService.adminRemoveItem(roomId, queueItemId);
    const io = getIO();
    if (io) {
      const playedTracks = await roomRepository.listPlayedItems(roomId);
      io.to(roomId).emit('queue:updated', { roomId, queue, playedTracks });
    }
    return { removed: true };
  }

  async deleteChatMessageAsAdmin(roomId: string, messageId: string): Promise<{ deleted: boolean }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }

    const result = await prisma.chatMessage.deleteMany({
      where: { id: messageId, roomId },
    });
    if (result.count === 0) {
      throw new AppError(404, 'NOT_FOUND', 'Message not found');
    }

    const io = getIO();
    if (io) {
      const snapshot = await syncService.getRoomSnapshot(roomId);
      io.to(roomId).emit('room:state', snapshot);
    }
    return { deleted: true };
  }

  async sendAnnouncementAsAdmin(
    roomId: string,
    message: string,
    adminUsername: string,
  ): Promise<{ message: ChatMessageDTO }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }
    if (room.isClosed) {
      throw new AppError(410, 'ROOM_CLOSED', 'Cannot announce in a closed room');
    }

    const adminUser = await this.ensureAdminUser(adminUsername);
    const created = await prisma.chatMessage.create({
      data: {
        roomId,
        senderId: adminUser.id,
        message: `[Admin] ${message}`,
        type: 'SYSTEM',
      },
      include: {
        sender: { select: { displayName: true, avatarUrl: true } },
      },
    });

    const dto: ChatMessageDTO = {
      id: created.id,
      roomId: created.roomId,
      senderId: created.senderId,
      senderName: created.sender.displayName,
      senderAvatarUrl: created.sender.avatarUrl,
      message: created.message,
      type: created.type,
      createdAt: created.createdAt.toISOString(),
    };

    const io = getIO();
    if (io) {
      io.to(roomId).emit('chat:message', dto);
    }

    return { message: dto };
  }

  async closeRoomAsAdmin(roomId: string): Promise<{ closed: boolean }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }
    if (room.isClosed) {
      return { closed: true };
    }

    await roomRepository.closeRoom(roomId);
    await syncService.cleanupRoom(roomId);
    await mediaService.cleanupRoomMedia(roomId);

    const io = getIO();
    if (io) {
      io.to(roomId).emit('room:closed', {
        roomId,
        reason: 'This room was closed by an administrator.',
      });
    }

    return { closed: true };
  }

  async deleteRoomAsAdmin(roomId: string): Promise<{ deleted: boolean }> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }

    const io = getIO();
    if (io) {
      io.to(roomId).emit('room:closed', {
        roomId,
        reason: 'This room was deleted by an administrator.',
      });
      const roomSockets = await io.in(roomId).fetchSockets();
      for (const s of roomSockets) {
        s.data.joinedRooms?.delete(roomId);
        await s.leave(roomId);
      }
    }

    await syncService.cleanupRoom(roomId);
    await mediaService.cleanupRoomMedia(roomId);
    await prisma.room.delete({ where: { id: roomId } });

    return { deleted: true };
  }
}

export const adminService = new AdminService();
