import { generateKeyPairSync, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { io as createClient, type Socket } from 'socket.io-client';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientToServerEvents, ServerToClientEvents } from '@listen-together/shared';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { storagePaths } from '../config/storage.js';
import { clearFirebaseCertCache } from '../modules/auth/firebaseToken.js';
import { mediaService } from '../modules/music/media.service.js';
import { PlaylistService, playlistService } from '../modules/playlists/playlist.service.js';
import { queueService } from '../modules/queue/queue.service.js';
import { createSocketServer } from '../socket/socketServer.js';

describe('Registered Account Playlists & Firebase Auth Exchange', () => {
  const originalFetch = globalThis.fetch;
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  function signMockFirebaseIdToken(overrides: Record<string, unknown> = {}): string {
    const now = Math.floor(Date.now() / 1000);
    return jwt.sign(
      {
        iss: `https://securetoken.google.com/${env.FIREBASE_PROJECT_ID}`,
        aud: env.FIREBASE_PROJECT_ID,
        auth_time: now - 10,
        sub: 'firebase-uid-alpha',
        email: 'alpha@example.com',
        email_verified: true,
        name: 'Alpha Listener',
        ...overrides,
      },
      privateKey,
      {
        algorithm: 'RS256',
        expiresIn: '1h',
        keyid: 'test-kid-1',
      },
    );
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    clearFirebaseCertCache();
    playlistService.clearMemoryForTest();
    mediaService.clearMemoryForTest();
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ 'test-kid-1': publicKey }), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=3600',
        },
      }),
    ) as unknown as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    clearFirebaseCertCache();
    playlistService.clearMemoryForTest();
    mediaService.clearMemoryForTest();
  });

  it('blocks unauthenticated callers and guest listeners from storing or listing playlists', async () => {
    const app = createApp();

    const unauthRes = await request(app).get('/api/playlists');
    expect(unauthRes.status).toBe(401);

    const guestRes = await request(app)
      .post('/api/auth/guest')
      .send({ displayName: 'Guest Bob' });
    expect(guestRes.status).toBe(200);
    expect(guestRes.body.user.isGuest).toBe(true);
    const guestToken = guestRes.body.token as string;

    const listGuestRes = await request(app)
      .get('/api/playlists')
      .set('Authorization', `Bearer ${guestToken}`);
    expect(listGuestRes.status).toBe(403);

    const createGuestRes = await request(app)
      .post('/api/playlists')
      .set('Authorization', `Bearer ${guestToken}`)
      .send({ name: 'Guest List' });
    expect(createGuestRes.status).toBe(403);
  });

  it('rejects unverified Firebase emails and allows verified account holders full playlist CRUD with ownership isolation', async () => {
    const app = createApp();

    const unverifiedIdToken = signMockFirebaseIdToken({
      sub: 'firebase-unverified',
      email: 'pending@example.com',
      email_verified: false,
    });
    const unverifiedRes = await request(app)
      .post('/api/auth/firebase')
      .send({ idToken: unverifiedIdToken });
    expect(unverifiedRes.status).toBe(403);

    // Sign in User A
    const userAIdToken = signMockFirebaseIdToken({
      sub: 'firebase-uid-alpha',
      email: 'alpha@example.com',
      name: 'Alpha User',
    });
    const authARes = await request(app)
      .post('/api/auth/firebase')
      .send({ idToken: userAIdToken });
    expect(authARes.status).toBe(200);
    expect(authARes.body.user.isGuest).toBe(false);
    expect(authARes.body.user.displayName).toBe('Alpha User');
    const tokenA = authARes.body.token as string;

    // Update display name keeps account non-guest
    const renameUserRes = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ displayName: 'Alpha Updated' });
    expect(renameUserRes.status).toBe(200);
    expect(renameUserRes.body.user.isGuest).toBe(false);
    expect(renameUserRes.body.user.displayName).toBe('Alpha Updated');

    // Create playlist with initial track
    const createRes = await request(app)
      .post('/api/playlists')
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        name: 'Roadtrip Mix',
        description: 'Late night favorites',
        tracks: [
          {
            provider: 'YOUTUBE',
            providerTrackId: 'dQw4w9WgXcQ',
            title: 'Track One',
            artist: 'Artist One',
            artworkUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
            durationMs: 212000,
          },
        ],
      });
    expect(createRes.status).toBe(201);
    const playlistId = createRes.body.playlist.id as string;
    expect(createRes.body.playlist.trackCount).toBe(1);

    // Add duplicate + new track via batch
    const addBatchRes = await request(app)
      .post(`/api/playlists/${playlistId}/tracks/batch`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({
        tracks: [
          {
            provider: 'YOUTUBE',
            providerTrackId: 'dQw4w9WgXcQ',
            title: 'Track One',
            artist: 'Artist One',
          },
          {
            provider: 'YOUTUBE',
            providerTrackId: '5qap5aO4i9A',
            title: 'Lo-Fi Stream',
            artist: 'ChilledCow',
          },
        ],
      });
    expect(addBatchRes.status).toBe(201);
    expect(addBatchRes.body.addedCount).toBe(1);
    expect(addBatchRes.body.playlist.trackCount).toBe(2);

    // User B cannot view/modify/delete User A's playlist
    const userBIdToken = signMockFirebaseIdToken({
      sub: 'firebase-uid-beta',
      email: 'beta@example.com',
      name: 'Beta User',
    });
    const authBRes = await request(app)
      .post('/api/auth/firebase')
      .send({ idToken: userBIdToken });
    expect(authBRes.status).toBe(200);
    const tokenB = authBRes.body.token as string;

    const listBRes = await request(app)
      .get('/api/playlists')
      .set('Authorization', `Bearer ${tokenB}`);
    expect(listBRes.status).toBe(200);
    expect(listBRes.body.playlists).toHaveLength(0);

    const hijackPatch = await request(app)
      .patch(`/api/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${tokenB}`)
      .send({ name: 'Hacked' });
    expect(hijackPatch.status).toBe(403);

    const hijackDelete = await request(app)
      .delete(`/api/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${tokenB}`);
    expect(hijackDelete.status).toBe(403);

    // User A can rename, remove track, and delete
    const patchRes = await request(app)
      .patch(`/api/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ name: 'Midnight Drive' });
    expect(patchRes.status).toBe(200);
    expect(patchRes.body.playlist.name).toBe('Midnight Drive');

    const firstItemId = addBatchRes.body.playlist.tracks[0].id as string;
    const removeTrackRes = await request(app)
      .delete(`/api/playlists/${playlistId}/tracks/${firstItemId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(removeTrackRes.status).toBe(200);
    expect(removeTrackRes.body.playlist.trackCount).toBe(1);

    const deleteRes = await request(app)
      .delete(`/api/playlists/${playlistId}`)
      .set('Authorization', `Bearer ${tokenA}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({ deleted: true });
  });

  it('allows registered accounts to upload MP3/MP4 files to playlists and stream them in rooms while blocking guests and other users', async () => {
    const app = createApp();
    const createdFilePaths: string[] = [];

    try {
      const guestRes = await request(app)
        .post('/api/auth/guest')
        .send({ displayName: 'Guest Uploader' });
      const guestToken = guestRes.body.token as string;

      const mp3Buffer = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00]);
      const mp4Buffer = Buffer.from([
        0x00, 0x00, 0x00, 0x18,
        0x66, 0x74, 0x79, 0x70, // ftyp
        0x6d, 0x70, 0x34, 0x32, // mp42
        0x00, 0x00, 0x00, 0x00,
      ]);

      // Guests and unauthenticated users cannot upload to /api/playlists/media
      const unauthUpload = await request(app)
        .post('/api/playlists/media')
        .set('Content-Type', 'audio/mpeg')
        .set('X-File-Name', 'song.mp3')
        .send(mp3Buffer);
      expect(unauthUpload.status).toBe(401);

      const guestUpload = await request(app)
        .post('/api/playlists/media')
        .set('Authorization', `Bearer ${guestToken}`)
        .set('Content-Type', 'audio/mpeg')
        .set('X-File-Name', 'song.mp3')
        .send(mp3Buffer);
      expect(guestUpload.status).toBe(403);

      // Sign in User A and User B
      const authARes = await request(app)
        .post('/api/auth/firebase')
        .send({
          idToken: signMockFirebaseIdToken({
            sub: 'firebase-upload-owner',
            email: 'owner@example.com',
            name: 'Media Owner',
          }),
        });
      expect(authARes.status).toBe(200);
      const tokenA = authARes.body.token as string;
      const userAId = authARes.body.user.id as string;

      const authBRes = await request(app)
        .post('/api/auth/firebase')
        .send({
          idToken: signMockFirebaseIdToken({
            sub: 'firebase-other-user',
            email: 'other@example.com',
            name: 'Other User',
          }),
        });
      expect(authBRes.status).toBe(200);
      const tokenB = authBRes.body.token as string;
      const userBId = authBRes.body.user.id as string;

      // Rejects spoofed/invalid file signature
      const invalidUpload = await request(app)
        .post('/api/playlists/media')
        .set('Authorization', `Bearer ${tokenA}`)
        .set('Content-Type', 'audio/mpeg')
        .set('X-File-Name', 'not-an-mp3.mp3')
        .send(Buffer.from('plain text masquerading as mp3'));
      expect(invalidUpload.status).toBe(400);

      // Upload valid MP3 and MP4
      const mp3Upload = await request(app)
        .post('/api/playlists/media')
        .set('Authorization', `Bearer ${tokenA}`)
        .set('Content-Type', 'audio/mpeg')
        .set('X-File-Name', encodeURIComponent('sunset-beats.mp3'))
        .set('X-Duration-Ms', '95000')
        .send(mp3Buffer);
      expect(mp3Upload.status).toBe(201);
      expect(mp3Upload.body.track.provider).toBe('UPLOAD');
      expect(mp3Upload.body.track.title).toBe('sunset-beats');
      expect(mp3Upload.body.track.durationMs).toBe(95000);
      createdFilePaths.push(path.resolve(storagePaths.uploadDir, mp3Upload.body.media.fileId));

      const mp4Upload = await request(app)
        .post('/api/playlists/media')
        .set('Authorization', `Bearer ${tokenA}`)
        .set('Content-Type', 'video/mp4')
        .set('X-File-Name', encodeURIComponent('concert-clip.mp4'))
        .send(mp4Buffer);
      expect(mp4Upload.status).toBe(201);
      expect(mp4Upload.body.media.kind).toBe('video');
      createdFilePaths.push(path.resolve(storagePaths.uploadDir, mp4Upload.body.media.fileId));

      // Save both uploaded tracks into User A's playlist
      const createPlaylistRes = await request(app)
        .post('/api/playlists')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({
          name: 'Local Uploads Mix',
          tracks: [mp3Upload.body.track, mp4Upload.body.track],
        });
      expect(createPlaylistRes.status).toBe(201);
      expect(createPlaylistRes.body.playlist.trackCount).toBe(2);

      // User B cannot attach User A's private upload to User B's playlist
      const userBPlaylist = await request(app)
        .post('/api/playlists')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({
          name: 'Stolen',
          tracks: [mp3Upload.body.track],
        });
      expect(userBPlaylist.status).toBe(403);

      // User B cannot queue User A's private upload into User B's room
      const roomBRes = await request(app)
        .post('/api/rooms')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({ name: 'Other Room', privacy: 'PRIVATE', queueMode: 'FCFS' });
      expect(roomBRes.status).toBe(201);
      await expect(
        queueService.addTrack(roomBRes.body.room.id, userBId, mp3Upload.body.track, null),
      ).rejects.toThrow();

      // User A creates a room and queues their uploaded playlist tracks cleanly
      const roomARes = await request(app)
        .post('/api/rooms')
        .set('Authorization', `Bearer ${tokenA}`)
        .send({ name: 'Upload Party', privacy: 'PRIVATE', queueMode: 'FCFS' });
      expect(roomARes.status).toBe(201);
      const roomAId = roomARes.body.room.id as string;

      const queued = await queueService.addTrack(roomAId, userAId, mp3Upload.body.track, null);
      expect(queued.queue).toHaveLength(1);

      const urlRes = await request(app)
        .get(`/api/rooms/${roomAId}/media/${encodeURIComponent(mp3Upload.body.media.fileId)}/url`)
        .set('Authorization', `Bearer ${tokenA}`);
      expect(urlRes.status).toBe(200);
      expect(urlRes.body.streamUrl).toContain(`/api/music/stream/${roomAId}/`);

      const streamRes = await request(app).get(urlRes.body.streamUrl);
      expect(streamRes.status).toBe(200);
      expect(Buffer.from(streamRes.body)).toEqual(mp3Buffer);
    } finally {
      await Promise.all(createdFilePaths.map((p) => fs.unlink(p).catch(() => undefined)));
    }
  });

  it('persists playlists across service restarts and re-login sessions without duplicates', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lt-playlist-restart-'));
    const playlistsFile = path.join(tmpDir, 'playlists.json');
    const app = createApp();

    try {
      const login1 = await request(app)
        .post('/api/auth/firebase')
        .send({
          idToken: signMockFirebaseIdToken({
            sub: 'google-uid-persistent',
            email: 'persist@example.com',
            name: 'Persistent User',
          }),
        })
        .expect(200);
      const ownerId = login1.body.user.id as string;

      // Simulate first server lifecycle
      const serviceRun1 = new PlaylistService({
        dataDir: tmpDir,
        playlistsFile,
        persistOnTest: true,
      });

      const created = await serviceRun1.createPlaylist(ownerId, {
        name: 'Saved After Restart',
        playbackPermission: 'HOST_ONLY',
        tracks: [
          {
            provider: 'YOUTUBE',
            providerTrackId: 'dQw4w9WgXcQ',
            title: 'Never Gonna Give You Up',
            artist: 'Rick Astley',
            durationMs: 212_000,
          },
        ],
      });

      expect(created.playbackPermission).toBe('HOST_ONLY');

      // Re-login with the same Google account produces the exact same ownerId
      const login2 = await request(app)
        .post('/api/auth/firebase')
        .send({
          idToken: signMockFirebaseIdToken({
            sub: 'google-uid-persistent',
            email: 'persist@example.com',
            name: 'Persistent User',
          }),
        })
        .expect(200);
      expect(login2.body.user.id).toBe(ownerId);

      // Simulate fresh server restart reading from disk
      const serviceRun2 = new PlaylistService({
        dataDir: tmpDir,
        playlistsFile,
        persistOnTest: true,
      });

      const loaded = await serviceRun2.listUserPlaylists(login2.body.user.id);
      expect(loaded).toHaveLength(1);
      expect(loaded[0]!.id).toBe(created.id);
      expect(loaded[0]!.name).toBe('Saved After Restart');
      expect(loaded[0]!.playbackPermission).toBe('HOST_ONLY');
      expect(loaded[0]!.trackCount).toBe(1);

      // Updating and reloading does not duplicate records
      await serviceRun2.updatePlaylist(ownerId, created.id, { playbackPermission: 'EVERYONE' });
      const reloaded = await serviceRun2.listUserPlaylists(ownerId);
      expect(reloaded).toHaveLength(1);
      expect(reloaded[0]!.playbackPermission).toBe('EVERYONE');
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it('syncs playlist Host Only permission updates immediately to active rooms and recreated rooms', async () => {
    const app = createApp();
    const httpServer = createServer(app);
    const io = createSocketServer(httpServer);

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });

    const addr = httpServer.address();
    if (!addr || typeof addr === 'string') {
      throw new Error('Failed to bind test HTTP server');
    }
    const port = addr.port;

    let guestSocket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
    try {
      const hostAuth = await request(app)
        .post('/api/auth/firebase')
        .send({
          idToken: signMockFirebaseIdToken({
            sub: `host-${randomUUID()}`,
            email: 'playlist-host@example.com',
            name: 'Playlist Host',
          }),
        })
        .expect(200);
      const hostToken = hostAuth.body.token as string;

      const guestAuth = await request(app)
        .post('/api/auth/guest')
        .send({ displayName: 'Room Listener' })
        .expect(200);
      const guestToken = guestAuth.body.token as string;

      const playlistRes = await request(app)
        .post('/api/playlists')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          name: 'Club Night',
          playbackPermission: 'EVERYONE',
          tracks: [
            {
              provider: 'YOUTUBE',
              providerTrackId: 'jfKfPfyJRdk',
              title: 'Lofi Stream',
              artist: 'Lofi Girl',
              durationMs: 180_000,
            },
          ],
        })
        .expect(201);
      const playlistId = playlistRes.body.playlist.id as string;

      const roomRes = await request(app)
        .post('/api/rooms')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          name: 'Club Night Room',
          privacy: 'PRIVATE',
          queueMode: 'FCFS',
          allowParticipantControl: true,
          allowParticipantQueue: true,
          sourcePlaylistId: playlistId,
        })
        .expect(201);
      const roomId = roomRes.body.room.id as string;
      const inviteCode = roomRes.body.room.inviteCode as string;

      await request(app)
        .post('/api/rooms/join-by-code')
        .set('Authorization', `Bearer ${guestToken}`)
        .send({ inviteCode })
        .expect(200);

      guestSocket = createClient(`http://127.0.0.1:${port}`, {
        transports: ['websocket'],
        auth: { token: guestToken },
      });

      await new Promise<void>((resolve, reject) => {
        guestSocket!.on('connect', () => {
          guestSocket!.emit('room:join', { roomId }, (ack) => {
            if (ack.ok) resolve();
            else reject(new Error(ack.error.message));
          });
        });
        guestSocket!.on('connect_error', reject);
      });

      const settingsUpdatedPromise = new Promise<any>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Timed out waiting for room:settingsUpdated')), 4000);
        guestSocket!.once('room:settingsUpdated', (payload) => {
          clearTimeout(timer);
          resolve(payload);
        });
      });

      // Toggle playlist permission to HOST_ONLY while room is active
      const patchRes = await request(app)
        .patch(`/api/playlists/${playlistId}`)
        .set('Authorization', `Bearer ${hostToken}`)
        .send({ playbackPermission: 'HOST_ONLY' })
        .expect(200);
      expect(patchRes.body.playlist.playbackPermission).toBe('HOST_ONLY');
      expect(patchRes.body.syncedRoomCount).toBe(1);

      const liveUpdate = await settingsUpdatedPromise;
      expect(liveUpdate.room.id).toBe(roomId);
      expect(liveUpdate.room.queueMode).toBe('HOST_ONLY');
      expect(liveUpdate.room.allowParticipantControl).toBe(false);
      expect(liveUpdate.room.allowParticipantQueue).toBe(false);

      // Participant can no longer queue or control playback in the active room
      await new Promise<void>((resolve) => {
        guestSocket!.emit(
          'queue:add',
          {
            roomId,
            track: {
              provider: 'YOUTUBE',
              providerTrackId: '9bZkp7q19f0',
              title: 'Sneak Add',
              artist: 'Guest',
            },
          },
          (ack) => {
            expect(ack.ok).toBe(false);
            if (!ack.ok) expect(ack.error.code).toBe('FORBIDDEN');
            resolve();
          },
        );
      });

      // Creating/restarting a room from that playlist inherits HOST_ONLY on the backend
      const recreatedRes = await request(app)
        .post('/api/rooms')
        .set('Authorization', `Bearer ${hostToken}`)
        .send({
          name: 'Club Night Restarted',
          privacy: 'PRIVATE',
          queueMode: 'FCFS',
          allowParticipantControl: true,
          allowParticipantQueue: true,
          sourcePlaylistId: playlistId,
        })
        .expect(201);
      expect(recreatedRes.body.room.queueMode).toBe('HOST_ONLY');
      expect(recreatedRes.body.room.allowParticipantControl).toBe(false);
      expect(recreatedRes.body.room.allowParticipantQueue).toBe(false);
    } finally {
      guestSocket?.disconnect();
      io.close();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  });
});
