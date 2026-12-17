import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { env } from '../config/env.js';
import { chatService } from '../modules/chat/chat.service.js';
import { stickersService } from '../modules/stickers/stickers.service.js';

describe('GIPHY Stickers API & Chat Sticker Security', () => {
  const originalKey = env.GIPHY_API_KEY;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    (stickersService as unknown as { cache: Map<string, unknown> }).cache.clear();
  });

  afterEach(() => {
    env.GIPHY_API_KEY = originalKey;
    globalThis.fetch = originalFetch;
  });

  it('requires auth, reports status without exposing key, and proxies GIPHY trending/search', async () => {
    const app = createApp();

    const unauthRes = await request(app).get('/api/stickers/trending');
    expect(unauthRes.status).toBe(401);

    const guestRes = await request(app)
      .post('/api/auth/guest')
      .send({ displayName: 'Maya' });
    expect(guestRes.status).toBe(200);
    const token = guestRes.body.token as string;

    env.GIPHY_API_KEY = '';
    const unconfiguredRes = await request(app)
      .get('/api/stickers/trending')
      .set('Authorization', `Bearer ${token}`);
    expect(unconfiguredRes.status).toBe(503);

    env.GIPHY_API_KEY = 'secret-giphy-test-key';
    const fetchSpy = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: [
            {
              id: 'abc123Sticker',
              title: 'Happy Dance',
              images: {
                fixed_height_downsampled: {
                  webp: 'https://media1.giphy.com/media/abc123Sticker/200_d.webp',
                  width: '200',
                  height: '200',
                },
                fixed_height: {
                  webp: 'https://media1.giphy.com/media/abc123Sticker/200.webp',
                  width: '200',
                  height: '200',
                },
              },
            },
            {
              id: 'maliciousItem',
              title: 'Blocked Host',
              images: {
                fixed_height: {
                  webp: 'https://evil.example.com/payload.webp',
                },
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    const statusRes = await request(app)
      .get('/api/stickers/status')
      .set('Authorization', `Bearer ${token}`);
    expect(statusRes.status).toBe(200);
    expect(statusRes.body).toEqual({ configured: true });

    const searchRes = await request(app)
      .get('/api/stickers/search?q=dance')
      .set('Authorization', `Bearer ${token}`);

    expect(searchRes.status).toBe(200);
    expect(searchRes.body.stickers).toHaveLength(1);
    expect(searchRes.body.stickers[0]).toMatchObject({
      id: 'abc123Sticker',
      title: 'Happy Dance',
      url: 'https://media1.giphy.com/media/abc123Sticker/200.webp',
    });
    expect(JSON.stringify(searchRes.body)).not.toContain('secret-giphy-test-key');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('persists valid GIPHY stickers in room chat and returns parsed sticker DTO', async () => {
    const app = createApp();
    const guestRes = await request(app)
      .post('/api/auth/guest')
      .send({ displayName: 'Rohan' });
    const token = guestRes.body.token as string;
    const userId = guestRes.body.user.id as string;

    const roomRes = await request(app)
      .post('/api/rooms')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Sticker Party' });
    expect(roomRes.status).toBe(201);
    const roomId = roomRes.body.room.id as string;

    const sent = await chatService.sendSticker(roomId, userId, {
      id: 'xyz789',
      title: 'Party Cat',
      previewUrl: 'https://media2.giphy.com/media/xyz789/200_d.webp',
      url: 'https://media2.giphy.com/media/xyz789/200.webp',
    });

    expect(sent.sticker).toMatchObject({
      id: 'xyz789',
      title: 'Party Cat',
      url: 'https://media2.giphy.com/media/xyz789/200.webp',
    });

    const snapshotRes = await request(app)
      .get(`/api/rooms/${roomId}`)
      .set('Authorization', `Bearer ${token}`);
    expect(snapshotRes.status).toBe(200);
    const lastMessage = snapshotRes.body.recentMessages.at(-1);
    expect(lastMessage.sticker).toMatchObject({
      id: 'xyz789',
      title: 'Party Cat',
      url: 'https://media2.giphy.com/media/xyz789/200.webp',
    });
  });
});
