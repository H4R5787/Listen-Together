import { randomUUID } from 'node:crypto';
import { createServer, type Server as HttpServer } from 'node:http';
import { io as createClient, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ClientToServerEvents,
  PlaybackStateDTO,
  RoomSnapshotDTO,
  ServerToClientEvents,
} from '@listen-together/shared';

// In-memory Prisma mock so Socket.IO + SyncService integration tests run deterministically without external DB services.
vi.mock('../db/prisma.js', () => {
  const users = new Map<string, any>();
  const rooms = new Map<string, any>();
  const participants = new Map<string, any>();
  const tracks = new Map<string, any>();
  const queueItems = new Map<string, any>();
  const chatMessages = new Map<string, any>();
  const playbackStates = new Map<string, any>();

  const db = {
    $connect: vi.fn(async () => undefined),
    $disconnect: vi.fn(async () => undefined),
    $queryRaw: vi.fn(async () => [1]),
    $transaction: vi.fn(async (arg: any) => {
      if (typeof arg === 'function') return arg(db);
      return Promise.all(arg);
    }),
    user: {
      findUnique: vi.fn(async ({ where }: any) => users.get(where.id) ?? null),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: randomUUID(),
          displayName: data.displayName,
          avatarUrl: data.avatarUrl ?? null,
          isGuest: data.isGuest ?? true,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        users.set(row.id, row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = { ...users.get(where.id), ...data, updatedAt: new Date() };
        users.set(where.id, row);
        return row;
      }),
    },
    room: {
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: randomUUID(),
          ...data,
          isClosed: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        rooms.set(row.id, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id) return rooms.get(where.id) ?? null;
        if (where.inviteCode) {
          return Array.from(rooms.values()).find((r) => r.inviteCode === where.inviteCode) ?? null;
        }
        return null;
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = { ...rooms.get(where.id), ...data, updatedAt: new Date() };
        rooms.set(where.id, row);
        return row;
      }),
    },
    roomParticipant: {
      findUnique: vi.fn(async ({ where }: any) => {
        const key = `${where.roomId_userId.roomId}:${where.roomId_userId.userId}`;
        const p = participants.get(key);
        if (!p) return null;
        const u = users.get(p.userId);
        return { ...p, user: { displayName: u.displayName, avatarUrl: u.avatarUrl } };
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: randomUUID(),
          ...data,
          joinedAt: new Date(),
          lastSeenAt: new Date(),
        };
        participants.set(`${data.roomId}:${data.userId}`, row);
        return row;
      }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = `${where.roomId_userId.roomId}:${where.roomId_userId.userId}`;
        const existing = participants.get(key);
        const row = existing
          ? { ...existing, ...update }
          : { id: randomUUID(), ...create, joinedAt: new Date(), lastSeenAt: new Date() };
        participants.set(key, row);
        const u = users.get(row.userId);
        return { ...row, user: { displayName: u.displayName, avatarUrl: u.avatarUrl } };
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const key = `${where.roomId_userId.roomId}:${where.roomId_userId.userId}`;
        const existing = participants.get(key);
        if (!existing) throw new Error('Not found');
        const row = { ...existing, ...data };
        participants.set(key, row);
        const u = users.get(row.userId);
        return { ...row, user: { displayName: u.displayName, avatarUrl: u.avatarUrl } };
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        for (const [k, v] of participants.entries()) {
          if (v.roomId === where.roomId) {
            participants.set(k, { ...v, ...data });
          }
        }
        return { count: 1 };
      }),
      findMany: vi.fn(async ({ where }: any) => {
        return Array.from(participants.values())
          .filter((p) => p.roomId === where.roomId)
          .map((p) => {
            const u = users.get(p.userId);
            return { ...p, user: { displayName: u.displayName, avatarUrl: u.avatarUrl } };
          });
      }),
      deleteMany: vi.fn(async ({ where }: any) => {
        participants.delete(`${where.roomId}:${where.userId}`);
        return { count: 1 };
      }),
    },
    track: {
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const key = `${where.provider_providerTrackId.provider}:${where.provider_providerTrackId.providerTrackId}`;
        const existing = tracks.get(key);
        const row = existing
          ? { ...existing, ...update }
          : { id: randomUUID(), ...create, createdAt: new Date() };
        tracks.set(key, row);
        return row;
      }),
    },
    queueItem: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: randomUUID(), ...data, createdAt: new Date() };
        queueItems.set(row.id, row);
        return row;
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        return (
          Array.from(queueItems.values()).find(
            (q) => q.id === where.id && q.roomId === where.roomId && q.status === where.status,
          ) ?? null
        );
      }),
      findMany: vi.fn(async ({ where }: any) => {
        return Array.from(queueItems.values())
          .filter((q) => q.roomId === where.roomId && q.status === where.status)
          .sort((a, b) => a.position - b.position)
          .map((q) => {
            const track = Array.from(tracks.values()).find((t) => t.id === q.trackId);
            const addedBy = users.get(q.addedById);
            return { ...q, track, addedBy: { displayName: addedBy.displayName } };
          });
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = { ...queueItems.get(where.id), ...data };
        queueItems.set(where.id, row);
        return row;
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        for (const [k, v] of queueItems.entries()) {
          if (v.roomId === where.roomId) {
            const statusMatch =
              typeof where.status === 'string'
                ? v.status === where.status
                : where.status?.in?.includes(v.status);
            if (statusMatch) {
              queueItems.set(k, { ...v, ...data });
            }
          }
        }
        return { count: 1 };
      }),
    },
    chatMessage: {
      create: vi.fn(async ({ data }: any) => {
        const row = { id: randomUUID(), ...data, createdAt: new Date() };
        chatMessages.set(row.id, row);
        const sender = users.get(row.senderId);
        return {
          ...row,
          sender: { displayName: sender.displayName, avatarUrl: sender.avatarUrl },
        };
      }),
      findMany: vi.fn(async ({ where }: any) => {
        return Array.from(chatMessages.values())
          .filter((m) => m.roomId === where.roomId)
          .map((m) => {
            const sender = users.get(m.senderId);
            return {
              ...m,
              sender: { displayName: sender.displayName, avatarUrl: sender.avatarUrl },
            };
          });
      }),
    },
    playbackState: {
      findUnique: vi.fn(async ({ where }: any) => {
        const row = playbackStates.get(where.roomId);
        if (!row) return null;
        const currentTrack = row.currentTrackId
          ? Array.from(tracks.values()).find((t) => t.id === row.currentTrackId) ?? null
          : null;
        return { ...row, currentTrack };
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = { ...data, updatedAt: new Date() };
        playbackStates.set(row.roomId, row);
        return row;
      }),
      upsert: vi.fn(async ({ where, create, update }: any) => {
        const existing = playbackStates.get(where.roomId);
        const row = existing
          ? { ...existing, ...update, updatedAt: new Date() }
          : { ...create, updatedAt: new Date() };
        playbackStates.set(where.roomId, row);
        return row;
      }),
    },
  };

  return {
    prisma: db,
    checkDatabaseHealth: vi.fn(async () => true),
  };
});

import { createApp } from '../app.js';
import { InMemoryPlaybackStateStore } from '../modules/sync/playbackState.store.js';
import { syncService } from '../modules/sync/sync.service.js';
import { trackTimerService } from '../modules/sync/trackTimer.service.js';
import { createSocketServer } from '../socket/socketServer.js';

type ClientSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function connectSocket(port: number, token: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const socket = createClient(`http://127.0.0.1:${port}`, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (err) => reject(err));
  });
}

function waitForEvent<K extends keyof ServerToClientEvents>(
  socket: ClientSocket,
  event: K,
): Promise<Parameters<ServerToClientEvents[K]>[0]> {
  return new Promise((resolve) => {
    socket.once(event, (payload: any) => resolve(payload));
  });
}

describe('Real-Time Socket.IO Synchronization Integration', () => {
  let httpServer: HttpServer;
  let port: number;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    app = createApp();
    httpServer = createServer(app);
    createSocketServer(httpServer);
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address();
    port = typeof addr === 'object' && addr ? addr.port : 0;
  });

  beforeEach(() => {
    syncService.setStore(new InMemoryPlaybackStateStore());
    trackTimerService.clearAll();
  });

  afterAll(async () => {
    trackTimerService.clearAll();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  it('synchronizes two clients across join, queue, play/pause, seek, skip, trackEnded idempotency, and reconnect', async () => {
    // 1. Create guest sessions for Alice (host) and Bob (listener)
    const aliceAuth = await request(app).post('/api/auth/guest').send({ displayName: 'Alice' });
    const bobAuth = await request(app).post('/api/auth/guest').send({ displayName: 'Bob' });
    expect(aliceAuth.status).toBe(200);
    expect(bobAuth.status).toBe(200);

    const aliceToken = aliceAuth.body.token as string;
    const bobToken = bobAuth.body.token as string;

    // 2. Alice creates a private room
    const createRes = await request(app)
      .post('/api/rooms')
      .set('Authorization', `Bearer ${aliceToken}`)
      .send({ name: 'Sync Test Room', privacy: 'PRIVATE', queueMode: 'FCFS' });
    expect(createRes.status).toBe(201);
    const roomId = createRes.body.room.id as string;
    const inviteCode = createRes.body.room.inviteCode as string;

    // 3. Reject invalid invite code
    const badJoin = await request(app)
      .post(`/api/rooms/${roomId}/join`)
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ inviteCode: 'WRONGCODE1' });
    expect(badJoin.status).toBe(403);

    // 4. Bob joins via invite code
    const goodJoin = await request(app)
      .post('/api/rooms/join-by-code')
      .set('Authorization', `Bearer ${bobToken}`)
      .send({ inviteCode });
    expect(goodJoin.status).toBe(200);

    // 5. Connect both Socket.IO clients and join room
    const aliceSocket = await connectSocket(port, aliceToken);
    const bobSocket = await connectSocket(port, bobToken);

    const aliceSnap = await new Promise<RoomSnapshotDTO>((resolve) => {
      aliceSocket.emit('room:join', { roomId }, (ack) => {
        if (ack.ok) resolve(ack.data);
      });
    });
    expect(aliceSnap.room.id).toBe(roomId);

    const participantJoinedPromise = waitForEvent(aliceSocket, 'room:participantJoined');
    const bobSnap = await new Promise<RoomSnapshotDTO>((resolve) => {
      bobSocket.emit('room:join', { roomId }, (ack) => {
        if (ack.ok) resolve(ack.data);
      });
    });
    const joinedNotice = await participantJoinedPromise;
    expect(joinedNotice.participants).toHaveLength(2);
    expect(bobSnap.participants).toHaveLength(2);

    // 6. NTP ping/pong check
    const pong = await new Promise<any>((resolve) => {
      aliceSocket.emit('sync:ping', { clientSendTime: Date.now() }, (p) => resolve(p));
    });
    expect(pong.serverReceiveTime).toBeGreaterThan(0);
    expect(pong.serverSendTime).toBeGreaterThanOrEqual(pong.serverReceiveTime);

    // 7. Alice adds track 1 (starts playing immediately) and track 2 (queued)
    const bobTrackEvent = waitForEvent(bobSocket, 'playback:trackChanged');
    await new Promise<void>((resolve) => {
      aliceSocket.emit(
        'queue:add',
        {
          roomId,
          track: {
            provider: 'YOUTUBE',
            providerTrackId: 'dQw4w9WgXcQ',
            title: 'Track One',
            artist: 'Artist A',
            durationMs: 200_000,
            isEmbeddable: true,
          },
        },
        (ack) => {
          expect(ack.ok).toBe(true);
          resolve();
        },
      );
    });
    const firstChanged = await bobTrackEvent;
    expect(firstChanged.currentTrack?.title).toBe('Track One');
    expect(firstChanged.playback.isPlaying).toBe(true);

    await new Promise<void>((resolve) => {
      bobSocket.emit(
        'queue:add',
        {
          roomId,
          track: {
            provider: 'YOUTUBE',
            providerTrackId: '9bZkp7q19f0',
            title: 'Track Two',
            artist: 'Artist B',
            durationMs: 180_000,
            isEmbeddable: true,
          },
        },
        (ack) => {
          expect(ack.ok).toBe(true);
          if (ack.ok) expect(ack.data.queue).toHaveLength(1);
          resolve();
        },
      );
    });

    // 8. Bob pauses and seeks; Alice receives synchronized playback:state
    const alicePaused = waitForEvent(aliceSocket, 'playback:state');
    const pauseAck = await new Promise<PlaybackStateDTO>((resolve) => {
      bobSocket.emit('playback:pause', { roomId }, (ack) => {
        if (ack.ok) resolve(ack.data);
      });
    });
    const alicePausedState = await alicePaused;
    expect(alicePausedState.isPlaying).toBe(false);
    expect(alicePausedState.stateVersion).toBe(pauseAck.stateVersion);

    // Stale expectedStateVersion is rejected!
    const staleAck = await new Promise<any>((resolve) => {
      aliceSocket.emit(
        'playback:play',
        { roomId, expectedStateVersion: pauseAck.stateVersion - 1 },
        (ack) => resolve(ack),
      );
    });
    expect(staleAck.ok).toBe(false);
    expect(staleAck.error.code).toBe('STALE_STATE');

    // Seek to 45,000 ms
    const bobSeeked = waitForEvent(bobSocket, 'playback:state');
    aliceSocket.emit('playback:seek', { roomId, positionMs: 45_000 });
    const seekedState = await bobSeeked;
    expect(seekedState.positionMs).toBe(45_000);

    // 9. Duplicate playback:trackEnded from both clients advances only once!
    const trackId = seekedState.currentTrackId!;
    const version = seekedState.stateVersion;

    const bobAdvancePromise = waitForEvent(bobSocket, 'playback:trackChanged');
    const [endAck1, endAck2] = await Promise.all([
      new Promise<any>((resolve) =>
        aliceSocket.emit('playback:trackEnded', { roomId, trackId, stateVersion: version }, resolve),
      ),
      new Promise<any>((resolve) =>
        bobSocket.emit('playback:trackEnded', { roomId, trackId, stateVersion: version }, resolve),
      ),
    ]);
    expect(endAck1.ok).toBe(true);
    expect(endAck2.ok).toBe(true);

    const advancedEvent = await bobAdvancePromise;
    expect(advancedEvent.currentTrack?.title).toBe('Track Two');

    // 10. Reconnection restores current track and position for Bob
    bobSocket.disconnect();
    const bobReconnected = await connectSocket(port, bobToken);
    const restoredSnap = await new Promise<RoomSnapshotDTO>((resolve) => {
      bobReconnected.emit('room:join', { roomId }, (ack) => {
        if (ack.ok) resolve(ack.data);
      });
    });
    expect(restoredSnap.playback.currentTrack?.title).toBe('Track Two');
    expect(restoredSnap.playback.isPlaying).toBe(true);

    // 11. Chat message delivery
    const aliceChatPromise = waitForEvent(aliceSocket, 'chat:message');
    bobReconnected.emit('chat:send', { roomId, message: 'Great track!' });
    const chatMsg = await aliceChatPromise;
    expect(chatMsg.message).toBe('Great track!');
    expect(chatMsg.senderName).toBe('Bob');

    aliceSocket.disconnect();
    bobReconnected.disconnect();
  });
});
