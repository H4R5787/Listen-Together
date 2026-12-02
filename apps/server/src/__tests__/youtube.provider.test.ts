import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  extractYouTubeVideoId,
  parseIso8601DurationMs,
  YouTubeMusicProvider,
} from '../modules/music/youtube.provider.js';

describe('YouTubeMusicProvider helpers', () => {
  it('parses ISO 8601 durations into milliseconds', () => {
    expect(parseIso8601DurationMs('PT3M45S')).toBe(225_000);
    expect(parseIso8601DurationMs('PT1H2M3S')).toBe(3_723_000);
    expect(parseIso8601DurationMs('PT45S')).toBe(45_000);
    expect(parseIso8601DurationMs('INVALID')).toBeNull();
  });

  it('extracts 11-char video IDs from various YouTube URLs', () => {
    expect(extractYouTubeVideoId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=12')).toBe('dQw4w9WgXcQ');
    expect(extractYouTubeVideoId('https://music.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(
      'dQw4w9WgXcQ',
    );
    expect(extractYouTubeVideoId('https://example.com/watch?v=123')).toBeNull();
  });
});

describe('YouTubeMusicProvider search', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('throws MUSIC_PROVIDER_NOT_CONFIGURED when API key is empty', async () => {
    const provider = new YouTubeMusicProvider('', 'US');
    await expect(provider.search('lofi beats')).rejects.toMatchObject({
      code: 'MUSIC_PROVIDER_NOT_CONFIGURED',
    });
  });

  it('queries search.list with videoEmbeddable=true and filters non-embeddable or blocked items', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            { id: { videoId: 'playable123' } },
            { id: { videoId: 'blocked_123' } },
            { id: { videoId: 'no_embed_12' } },
          ],
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          items: [
            {
              id: 'playable123',
              snippet: {
                title: 'Midnight Drive',
                channelTitle: 'Synth Channel',
                thumbnails: { high: { url: 'https://i.ytimg.com/vi/playable123/hqdefault.jpg' } },
              },
              contentDetails: { duration: 'PT4M10S' },
              status: { embeddable: true, privacyStatus: 'public' },
            },
            {
              id: 'blocked_123',
              snippet: { title: 'Blocked Track', channelTitle: 'Label' },
              contentDetails: {
                duration: 'PT3M00S',
                regionRestriction: { blocked: ['US'] },
              },
              status: { embeddable: true, privacyStatus: 'public' },
            },
            {
              id: 'no_embed_12',
              snippet: { title: 'No Embed', channelTitle: 'Label' },
              contentDetails: { duration: 'PT2M30S' },
              status: { embeddable: false, privacyStatus: 'public' },
            },
          ],
        }),
      } as Response);

    const provider = new YouTubeMusicProvider('test-api-key', 'US');
    const results = await provider.search('synthwave', 10);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('videoEmbeddable=true');
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      provider: 'YOUTUBE',
      providerTrackId: 'playable123',
      title: 'Midnight Drive',
      artist: 'Synth Channel',
      durationMs: 250_000,
      isEmbeddable: true,
    });
  });
});
