import { randomUUID } from 'node:crypto';
import type {
  ChatMessageType,
  MusicProviderType,
  ParticipantRole,
  PlaylistPlaybackPermission,
  QueueMode,
  RoomPrivacy,
} from '@listen-together/shared';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import { probeUrlTcp } from '../utils/tcpProbe.js';

export type QueueItemStatus = 'QUEUED' | 'PLAYING' | 'PLAYED' | 'REMOVED';

export interface UserRecord {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  isGuest: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface RoomRecord {
  id: string;
  name: string;
  ownerId: string;
  inviteCode: string;
  privacy: RoomPrivacy;
  queueMode: QueueMode;
  voteSkipThreshold: number;
  maxParticipants: number;
  allowParticipantControl: boolean;
  allowParticipantQueue: boolean;
  sourcePlaylistId?: string | null;
  isClosed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface RoomParticipantRecord {
  id: string;
  roomId: string;
  userId: string;
  role: ParticipantRole;
  isConnected: boolean;
  joinedAt: Date;
  lastSeenAt: Date;
}

export type RoomParticipantWithUser = RoomParticipantRecord & {
  user: { displayName: string; avatarUrl: string | null };
};

export interface TrackRecord {
  id: string;
  provider: MusicProviderType;
  providerTrackId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  durationMs: number | null;
  isEmbeddable: boolean;
  createdAt: Date;
}

export interface QueueItemRecord {
  id: string;
  roomId: string;
  trackId: string;
  addedById: string;
  position: number;
  status: QueueItemStatus;
  createdAt: Date;
  updatedAt?: Date;
}

export type QueueItemWithRelations = QueueItemRecord & {
  track: TrackRecord;
  addedBy: { displayName: string };
};

export interface ChatMessageRecord {
  id: string;
  roomId: string;
  senderId: string;
  message: string;
  type: ChatMessageType;
  createdAt: Date;
}

export type ChatMessageWithSender = ChatMessageRecord & {
  sender: { displayName: string; avatarUrl: string | null };
};

export interface PlaybackStateRecord {
  roomId: string;
  currentTrackId: string | null;
  isPlaying: boolean;
  positionMs: number;
  startedAtServerTime: bigint;
  stateVersion: number;
  lastTurnUserId: string | null;
  updatedAt: Date;
}

export type PlaybackStateWithTrack = PlaybackStateRecord & {
  currentTrack: TrackRecord | null;
};

export interface SavedPlaylistRecord {
  id: string;
  ownerId: string;
  name: string;
  description: string | null;
  playbackPermission: PlaylistPlaybackPermission;
  createdAt: Date;
  updatedAt: Date;
}

export interface SavedPlaylistTrackRecord {
  id: string;
  playlistId: string;
  trackId: string;
  position: number;
  addedAt: Date;
}

export type SavedPlaylistTrackWithTrack = SavedPlaylistTrackRecord & {
  track: TrackRecord;
};

export type SavedPlaylistWithTracks = SavedPlaylistRecord & {
  tracks: SavedPlaylistTrackWithTrack[];
};

export interface AppPrismaClient {
  $connect: () => Promise<void>;
  $disconnect: () => Promise<void>;
  $queryRaw: (query: TemplateStringsArray) => Promise<unknown[]>;
  $transaction: <T>(
    arg: ((tx: AppPrismaClient) => Promise<T>) | Array<Promise<unknown>>,
  ) => Promise<T>;
  user: {
    findUnique: (args: { where: { id: string } }) => Promise<UserRecord | null>;
    findMany: (args?: { orderBy?: unknown }) => Promise<UserRecord[]>;
    create: (args: {
      data: { id?: string; displayName: string; avatarUrl?: string | null; isGuest?: boolean };
    }) => Promise<UserRecord>;
    update: (args: {
      where: { id: string };
      data: Partial<{ displayName: string; avatarUrl: string | null; isGuest: boolean }>;
    }) => Promise<UserRecord>;
  };
  room: {
    create: (args: {
      data: Omit<RoomRecord, 'id' | 'isClosed' | 'createdAt' | 'updatedAt'>;
    }) => Promise<RoomRecord>;
    findUnique: (args: {
      where: { id?: string; inviteCode?: string };
    }) => Promise<RoomRecord | null>;
    findMany: (args?: {
      where?: { sourcePlaylistId?: string; ownerId?: string; isClosed?: boolean };
      orderBy?: unknown;
    }) => Promise<RoomRecord[]>;
    update: (args: {
      where: { id: string };
      data: Partial<RoomRecord>;
    }) => Promise<RoomRecord>;
    delete: (args: { where: { id: string } }) => Promise<RoomRecord>;
  };
  roomParticipant: {
    findUnique: (args: {
      where: { roomId_userId: { roomId: string; userId: string } };
      include?: unknown;
    }) => Promise<RoomParticipantWithUser | null>;
    create: (args: {
      data: { roomId: string; userId: string; role: ParticipantRole; isConnected: boolean };
    }) => Promise<RoomParticipantRecord>;
    upsert: (args: {
      where: { roomId_userId: { roomId: string; userId: string } };
      create: { roomId: string; userId: string; role: ParticipantRole; isConnected: boolean };
      update: Partial<RoomParticipantRecord>;
      include?: unknown;
    }) => Promise<RoomParticipantWithUser>;
    update: (args: {
      where: { roomId_userId: { roomId: string; userId: string } };
      data: Partial<RoomParticipantRecord>;
      include?: unknown;
    }) => Promise<RoomParticipantWithUser>;
    updateMany: (args: {
      where: { roomId: string };
      data: Partial<RoomParticipantRecord>;
    }) => Promise<{ count: number }>;
    findMany: (args?: {
      where?: { roomId?: string };
      include?: unknown;
      orderBy?: unknown;
    }) => Promise<RoomParticipantWithUser[]>;
    deleteMany: (args: {
      where: { roomId: string; userId: string };
    }) => Promise<{ count: number }>;
  };
  track: {
    upsert: (args: {
      where: {
        provider_providerTrackId: { provider: MusicProviderType; providerTrackId: string };
      };
      create: Omit<TrackRecord, 'id' | 'createdAt'>;
      update: Partial<TrackRecord>;
    }) => Promise<TrackRecord>;
  };
  queueItem: {
    create: (args: {
      data: Omit<QueueItemRecord, 'id' | 'createdAt'>;
    }) => Promise<QueueItemRecord>;
    findFirst: (args: {
      where: { id: string; roomId: string; status: QueueItemStatus };
    }) => Promise<QueueItemRecord | null>;
    findMany: (args?: {
      where?: { roomId?: string; status?: QueueItemStatus };
      include?: unknown;
      orderBy?: unknown;
    }) => Promise<QueueItemWithRelations[]>;
    update: (args: {
      where: { id: string };
      data: Partial<QueueItemRecord>;
    }) => Promise<QueueItemRecord>;
    updateMany: (args: {
      where: { roomId: string; status: QueueItemStatus | { in: QueueItemStatus[] } };
      data: Partial<QueueItemRecord>;
    }) => Promise<{ count: number }>;
  };
  chatMessage: {
    create: (args: {
      data: { roomId: string; senderId: string; message: string; type: ChatMessageType };
      include?: unknown;
    }) => Promise<ChatMessageWithSender>;
    findMany: (args?: {
      where?: { roomId?: string };
      include?: unknown;
      orderBy?: unknown;
      take?: number;
    }) => Promise<ChatMessageWithSender[]>;
    deleteMany: (args: {
      where: { id?: string; roomId?: string };
    }) => Promise<{ count: number }>;
  };
  playbackState: {
    findUnique: (args: {
      where: { roomId: string };
      include?: unknown;
    }) => Promise<PlaybackStateWithTrack | null>;
    findMany: (args?: { include?: unknown }) => Promise<PlaybackStateWithTrack[]>;
    create: (args: {
      data: Omit<PlaybackStateRecord, 'updatedAt' | 'lastTurnUserId'> & {
        lastTurnUserId?: string | null;
      };
    }) => Promise<PlaybackStateRecord>;
    upsert: (args: {
      where: { roomId: string };
      create: Omit<PlaybackStateRecord, 'updatedAt'>;
      update: Partial<PlaybackStateRecord>;
    }) => Promise<PlaybackStateRecord>;
  };
  adminCredential?: {
    findUnique: (args: { where: { id: string } }) => Promise<{
      id: string;
      username: string;
      email: string | null;
      passwordHash: string;
      createdAt: Date;
      updatedAt: Date;
    } | null>;
    upsert: (args: {
      where: { id: string };
      create: { id: string; username: string; email: string | null; passwordHash: string };
      update: { username: string; email: string | null; passwordHash: string };
    }) => Promise<{
      id: string;
      username: string;
      email: string | null;
      passwordHash: string;
      createdAt: Date;
      updatedAt: Date;
    }>;
  };
  savedPlaylist?: {
    findMany: (args: {
      where: { ownerId: string };
      include?: unknown;
      orderBy?: unknown;
    }) => Promise<SavedPlaylistWithTracks[]>;
    findUnique: (args: {
      where: { id: string };
      include?: unknown;
    }) => Promise<SavedPlaylistWithTracks | null>;
    count: (args: { where: { ownerId: string } }) => Promise<number>;
    create: (args: {
      data: {
        id?: string;
        ownerId: string;
        name: string;
        description: string | null;
        playbackPermission?: PlaylistPlaybackPermission;
      };
      include?: unknown;
    }) => Promise<SavedPlaylistWithTracks>;
    update: (args: {
      where: { id: string };
      data: Partial<{
        name: string;
        description: string | null;
        playbackPermission: PlaylistPlaybackPermission;
        updatedAt: Date;
      }>;
      include?: unknown;
    }) => Promise<SavedPlaylistWithTracks>;
    delete: (args: { where: { id: string } }) => Promise<SavedPlaylistRecord>;
  };
  savedPlaylistTrack?: {
    findMany: (args: {
      where: { playlistId: string };
      orderBy?: unknown;
    }) => Promise<SavedPlaylistTrackRecord[]>;
    findFirst: (args: { where: { id: string; playlistId: string } }) => Promise<SavedPlaylistTrackRecord | null>;
    create: (args: {
      data: { id?: string; playlistId: string; trackId: string; position: number };
    }) => Promise<SavedPlaylistTrackRecord>;
    delete: (args: { where: { id: string } }) => Promise<SavedPlaylistTrackRecord>;
  };
}

function createInMemoryPrismaClient(): AppPrismaClient {
  const users = new Map<string, UserRecord>();
  const rooms = new Map<string, RoomRecord>();
  const participants = new Map<string, RoomParticipantRecord>();
  const tracks = new Map<string, TrackRecord>();
  const queueItems = new Map<string, QueueItemRecord>();
  const chatMessages = new Map<string, ChatMessageRecord>();
  const playbackStates = new Map<string, PlaybackStateRecord>();
  const adminCredentials = new Map<
    string,
    {
      id: string;
      username: string;
      email: string | null;
      passwordHash: string;
      createdAt: Date;
      updatedAt: Date;
    }
  >();
  const savedPlaylists = new Map<string, SavedPlaylistRecord>();
  const savedPlaylistTracks = new Map<string, SavedPlaylistTrackRecord>();

  const getUserSummary = (userId: string) => {
    const u = users.get(userId);
    return {
      displayName: u?.displayName ?? 'Listener',
      avatarUrl: u?.avatarUrl ?? null,
    };
  };

  const client: AppPrismaClient = {
    $connect: async () => undefined,
    $disconnect: async () => undefined,
    $queryRaw: async (_query: TemplateStringsArray) => [1],
    $transaction: async <T>(
      arg: ((tx: AppPrismaClient) => Promise<T>) | Array<Promise<unknown>>,
    ): Promise<T> => {
      if (typeof arg === 'function') {
        return arg(client);
      }
      return Promise.all(arg) as unknown as T;
    },
    user: {
      findUnique: async ({ where }) => users.get(where.id) ?? null,
      findMany: async () =>
        Array.from(users.values()).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      create: async ({ data }) => {
        const now = new Date();
        const row: UserRecord = {
          id: data.id ?? randomUUID(),
          displayName: data.displayName,
          avatarUrl: data.avatarUrl ?? null,
          isGuest: data.isGuest ?? true,
          createdAt: now,
          updatedAt: now,
        };
        users.set(row.id, row);
        return row;
      },
      update: async ({ where, data }) => {
        const existing = users.get(where.id);
        if (!existing) throw new Error('User not found');
        const row: UserRecord = { ...existing, ...data, updatedAt: new Date() };
        users.set(where.id, row);
        return row;
      },
    },
    room: {
      create: async ({ data }) => {
        const now = new Date();
        const row: RoomRecord = {
          id: randomUUID(),
          ...data,
          sourcePlaylistId: data.sourcePlaylistId ?? null,
          maxParticipants: data.maxParticipants ?? 10,
          isClosed: false,
          createdAt: now,
          updatedAt: now,
        };
        rooms.set(row.id, row);
        return row;
      },
      findUnique: async ({ where }) => {
        if (where.id) return rooms.get(where.id) ?? null;
        if (where.inviteCode) {
          return Array.from(rooms.values()).find((r) => r.inviteCode === where.inviteCode) ?? null;
        }
        return null;
      },
      findMany: async (args) => {
        const where = args?.where;
        return Array.from(rooms.values())
          .filter((r) => {
            if (where?.sourcePlaylistId !== undefined && r.sourcePlaylistId !== where.sourcePlaylistId) {
              return false;
            }
            if (where?.ownerId !== undefined && r.ownerId !== where.ownerId) {
              return false;
            }
            if (where?.isClosed !== undefined && r.isClosed !== where.isClosed) {
              return false;
            }
            return true;
          })
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
      },
      update: async ({ where, data }) => {
        const existing = rooms.get(where.id);
        if (!existing) throw new Error('Room not found');
        const row: RoomRecord = { ...existing, ...data, updatedAt: new Date() };
        rooms.set(where.id, row);
        return row;
      },
      delete: async ({ where }) => {
        const existing = rooms.get(where.id);
        if (!existing) throw new Error('Room not found');
        rooms.delete(where.id);
        for (const [k, p] of participants.entries()) {
          if (p.roomId === where.id) participants.delete(k);
        }
        for (const [k, q] of queueItems.entries()) {
          if (q.roomId === where.id) queueItems.delete(k);
        }
        for (const [k, m] of chatMessages.entries()) {
          if (m.roomId === where.id) chatMessages.delete(k);
        }
        playbackStates.delete(where.id);
        return existing;
      },
    },
    roomParticipant: {
      findUnique: async ({ where }) => {
        const key = `${where.roomId_userId.roomId}:${where.roomId_userId.userId}`;
        const p = participants.get(key);
        if (!p) return null;
        return { ...p, user: getUserSummary(p.userId) };
      },
      create: async ({ data }) => {
        const now = new Date();
        const row: RoomParticipantRecord = {
          id: randomUUID(),
          ...data,
          joinedAt: now,
          lastSeenAt: now,
        };
        participants.set(`${data.roomId}:${data.userId}`, row);
        return row;
      },
      upsert: async ({ where, create, update }) => {
        const key = `${where.roomId_userId.roomId}:${where.roomId_userId.userId}`;
        const existing = participants.get(key);
        const now = new Date();
        const row: RoomParticipantRecord = existing
          ? { ...existing, ...update }
          : { id: randomUUID(), ...create, joinedAt: now, lastSeenAt: now };
        participants.set(key, row);
        return { ...row, user: getUserSummary(row.userId) };
      },
      update: async ({ where, data }) => {
        const key = `${where.roomId_userId.roomId}:${where.roomId_userId.userId}`;
        const existing = participants.get(key);
        if (!existing) throw new Error('Participant not found');
        const row: RoomParticipantRecord = { ...existing, ...data };
        participants.set(key, row);
        return { ...row, user: getUserSummary(row.userId) };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const [k, v] of participants.entries()) {
          if (v.roomId === where.roomId) {
            participants.set(k, { ...v, ...data });
            count += 1;
          }
        }
        return { count };
      },
      findMany: async (args) => {
        const roomId = args?.where?.roomId;
        return Array.from(participants.values())
          .filter((p) => (roomId ? p.roomId === roomId : true))
          .sort(
            (a, b) =>
              a.role.localeCompare(b.role) || a.joinedAt.getTime() - b.joinedAt.getTime(),
          )
          .map((p) => ({ ...p, user: getUserSummary(p.userId) }));
      },
      deleteMany: async ({ where }) => {
        const deleted = participants.delete(`${where.roomId}:${where.userId}`);
        return { count: deleted ? 1 : 0 };
      },
    },
    track: {
      upsert: async ({ where, create, update }) => {
        const key = `${where.provider_providerTrackId.provider}:${where.provider_providerTrackId.providerTrackId}`;
        const existing = tracks.get(key);
        const row: TrackRecord = existing
          ? { ...existing, ...update }
          : { id: randomUUID(), ...create, createdAt: new Date() };
        tracks.set(key, row);
        return row;
      },
    },
    queueItem: {
      create: async ({ data }) => {
        const now = new Date();
        const row: QueueItemRecord = {
          id: randomUUID(),
          ...data,
          createdAt: now,
          updatedAt: now,
        };
        queueItems.set(row.id, row);
        return row;
      },
      findFirst: async ({ where }) => {
        return (
          Array.from(queueItems.values()).find(
            (q) => q.id === where.id && q.roomId === where.roomId && q.status === where.status,
          ) ?? null
        );
      },
      findMany: async (args) => {
        const roomId = args?.where?.roomId;
        const status = args?.where?.status;
        return Array.from(queueItems.values())
          .filter(
            (q) =>
              (roomId ? q.roomId === roomId : true) &&
              (status ? q.status === status : true),
          )
          .sort((a, b) => a.position - b.position || a.createdAt.getTime() - b.createdAt.getTime())
          .map((q) => {
            const track = Array.from(tracks.values()).find((t) => t.id === q.trackId)!;
            const addedBy = getUserSummary(q.addedById);
            return { ...q, track, addedBy: { displayName: addedBy.displayName } };
          });
      },
      update: async ({ where, data }) => {
        const existing = queueItems.get(where.id);
        if (!existing) throw new Error('Queue item not found');
        const row: QueueItemRecord = { ...existing, ...data, updatedAt: new Date() };
        queueItems.set(where.id, row);
        return row;
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        const now = new Date();
        for (const [k, v] of queueItems.entries()) {
          if (v.roomId === where.roomId) {
            const statusMatch =
              typeof where.status === 'string'
                ? v.status === where.status
                : where.status?.in?.includes(v.status);
            if (statusMatch) {
              queueItems.set(k, { ...v, ...data, updatedAt: now });
              count += 1;
            }
          }
        }
        return { count };
      },
    },
    chatMessage: {
      create: async ({ data }) => {
        const row: ChatMessageRecord = { id: randomUUID(), ...data, createdAt: new Date() };
        chatMessages.set(row.id, row);
        return { ...row, sender: getUserSummary(row.senderId) };
      },
      findMany: async (args) => {
        const roomId = args?.where?.roomId;
        const take = args?.take;
        const sorted = Array.from(chatMessages.values())
          .filter((m) => (roomId ? m.roomId === roomId : true))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const limited = typeof take === 'number' ? sorted.slice(0, take) : sorted;
        return limited.map((m) => ({ ...m, sender: getUserSummary(m.senderId) }));
      },
      deleteMany: async ({ where }) => {
        let count = 0;
        for (const [k, m] of chatMessages.entries()) {
          const idMatch = where.id ? m.id === where.id : true;
          const roomMatch = where.roomId ? m.roomId === where.roomId : true;
          if (idMatch && roomMatch) {
            chatMessages.delete(k);
            count += 1;
          }
        }
        return { count };
      },
    },
    playbackState: {
      findUnique: async ({ where }) => {
        const row = playbackStates.get(where.roomId);
        if (!row) return null;
        const currentTrack = row.currentTrackId
          ? (Array.from(tracks.values()).find((t) => t.id === row.currentTrackId) ?? null)
          : null;
        return { ...row, currentTrack };
      },
      findMany: async () => {
        return Array.from(playbackStates.values()).map((row) => {
          const currentTrack = row.currentTrackId
            ? (Array.from(tracks.values()).find((t) => t.id === row.currentTrackId) ?? null)
            : null;
          return { ...row, currentTrack };
        });
      },
      create: async ({ data }) => {
        const row: PlaybackStateRecord = {
          ...data,
          lastTurnUserId: data.lastTurnUserId ?? null,
          updatedAt: new Date(),
        };
        playbackStates.set(row.roomId, row);
        return row;
      },
      upsert: async ({ where, create, update }) => {
        const existing = playbackStates.get(where.roomId);
        const row: PlaybackStateRecord = existing
          ? { ...existing, ...update, updatedAt: new Date() }
          : { ...create, updatedAt: new Date() };
        playbackStates.set(where.roomId, row);
        return row;
      },
    },
    adminCredential: {
      findUnique: async ({ where }) => adminCredentials.get(where.id) ?? null,
      upsert: async ({ where, create, update }) => {
        const existing = adminCredentials.get(where.id);
        const now = new Date();
        const row = existing
          ? { ...existing, ...update, updatedAt: now }
          : { ...create, createdAt: now, updatedAt: now };
        adminCredentials.set(where.id, row);
        return row;
      },
    },
    savedPlaylist: {
      findMany: async ({ where }) => {
        const hydrate = (pl: SavedPlaylistRecord): SavedPlaylistWithTracks => {
          const items = Array.from(savedPlaylistTracks.values())
            .filter((t) => t.playlistId === pl.id)
            .sort((a, b) => a.position - b.position || a.addedAt.getTime() - b.addedAt.getTime())
            .map((item) => {
              const track = Array.from(tracks.values()).find((t) => t.id === item.trackId)!;
              return { ...item, track };
            })
            .filter((item) => Boolean(item.track));
          return { ...pl, tracks: items };
        };

        return Array.from(savedPlaylists.values())
          .filter((p) => p.ownerId === where.ownerId)
          .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
          .map(hydrate);
      },
      findUnique: async ({ where }) => {
        const pl = savedPlaylists.get(where.id);
        if (!pl) return null;
        const items = Array.from(savedPlaylistTracks.values())
          .filter((t) => t.playlistId === pl.id)
          .sort((a, b) => a.position - b.position || a.addedAt.getTime() - b.addedAt.getTime())
          .map((item) => {
            const track = Array.from(tracks.values()).find((t) => t.id === item.trackId)!;
            return { ...item, track };
          })
          .filter((item) => Boolean(item.track));
        return { ...pl, tracks: items };
      },
      count: async ({ where }) =>
        Array.from(savedPlaylists.values()).filter((p) => p.ownerId === where.ownerId).length,
      create: async ({ data }) => {
        const now = new Date();
        const row: SavedPlaylistRecord = {
          id: data.id ?? randomUUID(),
          ownerId: data.ownerId,
          name: data.name,
          description: data.description,
          playbackPermission: data.playbackPermission ?? 'EVERYONE',
          createdAt: now,
          updatedAt: now,
        };
        savedPlaylists.set(row.id, row);
        return { ...row, tracks: [] };
      },
      update: async ({ where, data }) => {
        const existing = savedPlaylists.get(where.id);
        if (!existing) throw new Error('Playlist not found');
        const row: SavedPlaylistRecord = {
          ...existing,
          ...data,
          updatedAt: data.updatedAt ?? new Date(),
        };
        savedPlaylists.set(where.id, row);
        const items = Array.from(savedPlaylistTracks.values())
          .filter((t) => t.playlistId === row.id)
          .sort((a, b) => a.position - b.position || a.addedAt.getTime() - b.addedAt.getTime())
          .map((item) => {
            const track = Array.from(tracks.values()).find((t) => t.id === item.trackId)!;
            return { ...item, track };
          })
          .filter((item) => Boolean(item.track));
        return { ...row, tracks: items };
      },
      delete: async ({ where }) => {
        const existing = savedPlaylists.get(where.id);
        if (!existing) throw new Error('Playlist not found');
        savedPlaylists.delete(where.id);
        for (const [k, item] of savedPlaylistTracks.entries()) {
          if (item.playlistId === where.id) {
            savedPlaylistTracks.delete(k);
          }
        }
        return existing;
      },
    },
    savedPlaylistTrack: {
      findMany: async ({ where }) =>
        Array.from(savedPlaylistTracks.values())
          .filter((t) => t.playlistId === where.playlistId)
          .sort((a, b) => a.position - b.position || a.addedAt.getTime() - b.addedAt.getTime()),
      findFirst: async ({ where }) =>
        Array.from(savedPlaylistTracks.values()).find(
          (t) => t.id === where.id && t.playlistId === where.playlistId,
        ) ?? null,
      create: async ({ data }) => {
        const row: SavedPlaylistTrackRecord = {
          id: data.id ?? randomUUID(),
          playlistId: data.playlistId,
          trackId: data.trackId,
          position: data.position,
          addedAt: new Date(),
        };
        savedPlaylistTracks.set(row.id, row);
        return row;
      },
      delete: async ({ where }) => {
        const existing = savedPlaylistTracks.get(where.id);
        if (!existing) throw new Error('Playlist track not found');
        savedPlaylistTracks.delete(where.id);
        return existing;
      },
    },
  };

  return client;
}

declare global {
  var __prisma: AppPrismaClient | undefined;
}

let usingPostgres = false;

export function isUsingPostgres(): boolean {
  return usingPostgres;
}

async function initPrismaClient(): Promise<AppPrismaClient | null> {
  if (!env.DATABASE_URL) {
    logger.info('[AI Studio] DATABASE_URL not configured — using in-memory data store');
    return null;
  }

  const reachable = await probeUrlTcp(env.DATABASE_URL, 5432, 2000);
  if (!reachable) {
    logger.info('[AI Studio] PostgreSQL server not reachable — using in-memory data store');
    return null;
  }

  try {
    const mod = await import('@prisma/client');
    const PrismaClientCtor = mod.PrismaClient as unknown as new (opts: {
      log: string[];
    }) => AppPrismaClient;
    const realClient = new PrismaClientCtor({
      log: env.IS_PROD ? ['error', 'warn'] : ['error'],
    });
    await realClient.$connect();
    usingPostgres = true;
    logger.info('Connected to PostgreSQL via Prisma');
    return realClient;
  } catch (err) {
    logger.info(
      { reason: err instanceof Error ? err.message : 'unavailable' },
      '[AI Studio] PostgreSQL/Prisma unavailable — using in-memory data store',
    );
    return null;
  }
}

export const prisma: AppPrismaClient = globalThis.__prisma ?? createInMemoryPrismaClient();
const activeClient: AppPrismaClient = prisma;

if (!env.IS_PROD) {
  globalThis.__prisma = activeClient;
}

export async function connectDatabase(): Promise<void> {
  if (env.DATABASE_URL) {
    const resolved = await initPrismaClient();
    if (resolved && resolved !== activeClient) {
      Object.assign(activeClient, resolved);
    }
  } else {
    logger.info('[AI Studio] Using in-memory database store (no external PostgreSQL configured)');
  }
}

export async function disconnectDatabase(): Promise<void> {
  await activeClient.$disconnect();
}

export async function checkDatabaseHealth(): Promise<boolean> {
  try {
    await activeClient.$queryRaw`SELECT 1`;
    return true;
  } catch {
    return false;
  }
}
