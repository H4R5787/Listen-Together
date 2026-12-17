import { createServer, type Server as HttpServer } from 'node:http';
import { io as createClient, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type {
  AdminDashboardDTO,
  AdminRoomSummaryDTO,
  ClientToServerEvents,
  ServerToClientEvents,
} from '@listen-together/shared';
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

describe('Admin Panel API & Username/Email Auth Integration', () => {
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

  it('supports admin setup, login with username OR email, and isolates regular guest tokens', async () => {
    const statusBefore = await request(app).get('/api/admin/auth/status').expect(200);
    expect(statusBefore.body).toEqual({ setupRequired: true, envConfigured: false });

    await request(app)
      .post('/api/admin/auth/setup')
      .send({ username: 'a', passcode: 'short' })
      .expect(400);

    await request(app)
      .post('/api/admin/auth/login')
      .send({ identifier: 'superadmin', passcode: 'StrongAdminPass1!' })
      .expect(409);

    const setupRes = await request(app)
      .post('/api/admin/auth/setup')
      .send({
        username: 'SuperAdmin',
        email: 'Admin@ListenTogether.app',
        passcode: 'StrongAdminPass1!',
      })
      .expect(201);
    expect(typeof setupRes.body.token).toBe('string');
    expect(setupRes.body.admin).toEqual({
      username: 'superadmin',
      email: 'admin@listentogether.app',
    });

    const statusAfter = await request(app).get('/api/admin/auth/status').expect(200);
    expect(statusAfter.body).toEqual({ setupRequired: false, envConfigured: false });

    // Reject duplicate setup
    await request(app)
      .post('/api/admin/auth/setup')
      .send({ username: 'other', email: 'other@example.com', passcode: 'AnotherPass123!' })
      .expect(409);

    // Reject wrong identifier or wrong password
    await request(app)
      .post('/api/admin/auth/login')
      .send({ identifier: 'unknown', passcode: 'StrongAdminPass1!' })
      .expect(401);

    await request(app)
      .post('/api/admin/auth/login')
      .send({ identifier: 'superadmin', passcode: 'WrongPass123!' })
      .expect(401);

    // Login using admin username
    const usernameLoginRes = await request(app)
      .post('/api/admin/auth/login')
      .send({ identifier: 'superadmin', passcode: 'StrongAdminPass1!' })
      .expect(200);
    expect(typeof usernameLoginRes.body.token).toBe('string');

    // Login using admin email (case-insensitive)
    const emailLoginRes = await request(app)
      .post('/api/admin/auth/login')
      .send({ identifier: 'ADMIN@listentogether.app', passcode: 'StrongAdminPass1!' })
      .expect(200);
    expect(typeof emailLoginRes.body.token).toBe('string');

    // Reject unauthenticated and regular guest JWTs
    await request(app).get('/api/admin/overview').expect(401);

    const guestRes = await request(app)
      .post('/api/auth/guest')
      .send({ displayName: 'RegularUser' })
      .expect(200);
    await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${guestRes.body.token}`)
      .expect(401);

    const overviewRes = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${emailLoginRes.body.token}`)
      .expect(200);
    expect(overviewRes.body.overview.databaseMode).toBe('in-memory');
  });

  it('reports live hosts, connected people names, usage stats, and supports closing a room as admin', async () => {
    const loginRes = await request(app)
      .post('/api/admin/auth/login')
      .send({ identifier: 'admin@listentogether.app', passcode: 'StrongAdminPass1!' })
      .expect(200);
    const adminToken = loginRes.body.token as string;

    const hostAuth = await request(app)
      .post('/api/auth/guest')
      .send({ displayName: 'DJ Aanya' })
      .expect(200);
    const listenerAuth = await request(app)
      .post('/api/auth/guest')
      .send({ displayName: 'Vikram' })
      .expect(200);

    const hostToken = hostAuth.body.token as string;
    const listenerToken = listenerAuth.body.token as string;

    const createRoomRes = await request(app)
      .post('/api/rooms')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ name: 'Midnight Synth', privacy: 'PRIVATE', queueMode: 'FCFS', maxParticipants: 10 })
      .expect(201);

    const roomId = createRoomRes.body.room.id as string;
    const inviteCode = createRoomRes.body.room.inviteCode as string;

    await request(app)
      .post('/api/rooms/join-by-code')
      .set('Authorization', `Bearer ${listenerToken}`)
      .send({ inviteCode })
      .expect(200);

    const hostSocket = await connectSocket(port, hostToken);
    const listenerSocket = await connectSocket(port, listenerToken);

    await new Promise<void>((resolve) => {
      hostSocket.emit('room:join', { roomId }, (ack) => {
        expect(ack.ok).toBe(true);
        resolve();
      });
    });
    await new Promise<void>((resolve) => {
      listenerSocket.emit('room:join', { roomId }, (ack) => {
        expect(ack.ok).toBe(true);
        resolve();
      });
    });

    await new Promise<void>((resolve) => {
      hostSocket.emit(
        'queue:add',
        {
          roomId,
          track: {
            provider: 'YOUTUBE',
            providerTrackId: 'dQw4w9WgXcQ',
            title: 'Synthwave Horizon',
            artist: 'FM-84',
            durationMs: 210_000,
            isEmbeddable: true,
          },
        },
        (ack) => {
          expect(ack.ok).toBe(true);
          resolve();
        },
      );
    });

    await new Promise<void>((resolve) => {
      listenerSocket.emit('chat:send', { roomId, message: 'Awesome track!' }, (ack) => {
        expect(ack.ok).toBe(true);
        resolve();
      });
    });

    const overviewRes = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const { overview, rooms, users } = overviewRes.body as AdminDashboardDTO;
    expect(overview.activeRooms).toBeGreaterThanOrEqual(1);
    expect(overview.activeHosts).toBeGreaterThanOrEqual(1);
    expect(overview.connectedHosts).toBeGreaterThanOrEqual(1);
    expect(overview.connectedPeople).toBeGreaterThanOrEqual(2);
    expect(overview.liveSockets).toBeGreaterThanOrEqual(2);
    expect(overview.totalTracksHandled).toBeGreaterThanOrEqual(1);
    expect(overview.totalChatMessages).toBeGreaterThanOrEqual(1);

    const targetRoom = rooms.find((r): r is AdminRoomSummaryDTO => r.id === roomId);
    expect(targetRoom).toBeDefined();
    expect(targetRoom?.name).toBe('Midnight Synth');
    expect(targetRoom?.hostName).toBe('DJ Aanya');
    expect(targetRoom?.hostConnected).toBe(true);
    expect(targetRoom?.connectedCount).toBe(2);
    expect(targetRoom?.isPlaying).toBe(true);
    expect(targetRoom?.currentTrackTitle).toBe('Synthwave Horizon');
    expect(targetRoom?.chatMessageCount).toBe(1);
    expect(targetRoom?.participants.map((p) => p.displayName)).toEqual(
      expect.arrayContaining(['DJ Aanya', 'Vikram']),
    );

    const hostUser = users.find((u) => u.displayName === 'DJ Aanya');
    const listenerUser = users.find((u) => u.displayName === 'Vikram');
    expect(hostUser?.isHost).toBe(true);
    expect(hostUser?.isConnected).toBe(true);
    expect(listenerUser?.isHost).toBe(false);
    expect(listenerUser?.isConnected).toBe(true);

    // 1. Admin inspects full room details (participants, playback, queue, chat)
    const detailRes = await request(app)
      .get(`/api/admin/rooms/${roomId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(detailRes.body.room.id).toBe(roomId);
    expect(detailRes.body.participants).toHaveLength(2);
    expect(detailRes.body.playback.currentTrack.title).toBe('Synthwave Horizon');
    expect(detailRes.body.messages.some((m: { message: string }) => m.message === 'Awesome track!')).toBe(
      true,
    );

    // 2. Admin enters the private room directly
    const enterRes = await request(app)
      .post(`/api/admin/rooms/${roomId}/enter`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(enterRes.body.roomId).toBe(roomId);
    expect(typeof enterRes.body.token).toBe('string');

    const adminRoomSocket = await connectSocket(port, enterRes.body.token as string);
    await new Promise<void>((resolve) => {
      adminRoomSocket.emit('room:join', { roomId }, (ack) => {
        expect(ack.ok).toBe(true);
        resolve();
      });
    });

    // 3. Admin sends a system announcement and pauses playback
    const hostAnnouncement = new Promise<{ message: string; type: string }>((resolve) => {
      hostSocket.once('chat:message', (msg) => resolve(msg));
    });
    await request(app)
      .post(`/api/admin/rooms/${roomId}/announce`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ message: 'Server maintenance in 30 minutes' })
      .expect(201);
    const annMsg = await hostAnnouncement;
    expect(annMsg.type).toBe('SYSTEM');
    expect(annMsg.message).toContain('Server maintenance in 30 minutes');

    const pausedEvent = new Promise<{ isPlaying: boolean }>((resolve) => {
      hostSocket.once('playback:state', (state) => resolve(state));
    });
    await request(app)
      .post(`/api/admin/rooms/${roomId}/playback`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'pause' })
      .expect(200);
    expect((await pausedEvent).isPlaying).toBe(false);

    // 4. Admin removes Vikram from the room -> Vikram receives room:closed and host receives room:participantLeft
    const kickedNotice = new Promise<{ roomId: string; reason: string }>((resolve) => {
      listenerSocket.once('room:closed', (payload) => resolve(payload));
    });
    const hostLeftNotice = new Promise<{ userId: string }>((resolve) => {
      hostSocket.once('room:participantLeft', (payload) => resolve(payload));
    });

    await request(app)
      .post(`/api/admin/rooms/${roomId}/participants/${listenerAuth.body.user.id}/remove`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect((await kickedNotice).reason).toMatch(/removed/i);
    expect((await hostLeftNotice).userId).toBe(listenerAuth.body.user.id);

    // 5. Admin permanently deletes the room
    const roomDeletedEvent = new Promise<{ roomId: string; reason: string }>((resolve) => {
      hostSocket.once('room:closed', (payload) => resolve(payload));
    });

    await request(app)
      .delete(`/api/admin/rooms/${roomId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const deletedNotice = await roomDeletedEvent;
    expect(deletedNotice.roomId).toBe(roomId);
    expect(deletedNotice.reason).toMatch(/deleted/i);

    await request(app)
      .get(`/api/admin/rooms/${roomId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    const afterDeleteRes = await request(app)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect((afterDeleteRes.body as AdminDashboardDTO).rooms.some((r) => r.id === roomId)).toBe(
      false,
    );

    adminRoomSocket.disconnect();
    hostSocket.disconnect();
    listenerSocket.disconnect();
  });
});
