import { generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { clearFirebaseCertCache } from '../modules/auth/firebaseToken.js';
import { playlistService } from '../modules/playlists/playlist.service.js';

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
});
