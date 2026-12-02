import { createHash } from 'node:crypto';
import type { MusicSearchResult, TrackDTO } from '@listen-together/shared';
import type { Redis } from 'ioredis';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import type { MusicProvider } from './music.provider.js';
import { extractYouTubeVideoId, YouTubeMusicProvider } from './youtube.provider.js';

export function toTrackDTO(track: {
  id: string;
  provider: 'YOUTUBE';
  providerTrackId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  durationMs: number | null;
  isEmbeddable: boolean;
}): TrackDTO {
  return {
    id: track.id,
    provider: track.provider,
    providerTrackId: track.providerTrackId,
    title: track.title,
    artist: track.artist,
    artworkUrl: track.artworkUrl,
    durationMs: track.durationMs,
    isEmbeddable: track.isEmbeddable,
  };
}

export class MusicService {
  constructor(
    private readonly provider: MusicProvider = new YouTubeMusicProvider(),
    private redis: Redis | null = null,
  ) {}

  setRedis(redis: Redis): void {
    this.redis = redis;
  }

  getStatus(): { provider: string; searchConfigured: boolean; urlResolveSupported: boolean } {
    return {
      provider: this.provider.providerType,
      searchConfigured: this.provider.isConfigured(),
      urlResolveSupported: true,
    };
  }

  async search(query: string, limit = 12): Promise<MusicSearchResult[]> {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return [];

    // If the user pasted a direct YouTube URL or 11-char video ID, resolve it directly (saves 100 quota units!).
    const maybeVideoId = extractYouTubeVideoId(query);
    if (maybeVideoId) {
      const resolved = await this.resolveTrack(query);
      return resolved ? [resolved] : [];
    }

    const cacheKey = `lt:music:search:${this.provider.providerType}:${createHash('sha1')
      .update(`${normalized}:${limit}`)
      .digest('hex')}`;

    if (this.redis) {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        return JSON.parse(cached) as MusicSearchResult[];
      }
    }

    const results = await this.provider.search(query.trim(), limit);

    if (this.redis && results.length > 0) {
      await this.redis.set(
        cacheKey,
        JSON.stringify(results),
        'EX',
        env.YOUTUBE_SEARCH_CACHE_TTL_SECONDS,
      );
    }

    return results;
  }

  async resolveTrack(urlOrId: string): Promise<MusicSearchResult | null> {
    const videoId = extractYouTubeVideoId(urlOrId);
    if (!videoId) return null;

    const cacheKey = `lt:music:track:${this.provider.providerType}:${videoId}`;
    if (this.redis) {
      const cached = await this.redis.get(cacheKey);
      if (cached) {
        return JSON.parse(cached) as MusicSearchResult;
      }
    }

    const result = await this.provider.resolveUrl(videoId);
    if (this.redis && result) {
      await this.redis.set(cacheKey, JSON.stringify(result), 'EX', 3600);
    }

    return result;
  }

  async upsertTrack(input: {
    provider: 'YOUTUBE';
    providerTrackId: string;
    title: string;
    artist: string;
    artworkUrl?: string | null;
    durationMs?: number | null;
    isEmbeddable?: boolean;
  }): Promise<TrackDTO> {
    const record = await prisma.track.upsert({
      where: {
        provider_providerTrackId: {
          provider: input.provider,
          providerTrackId: input.providerTrackId,
        },
      },
      update: {
        title: input.title,
        artist: input.artist,
        artworkUrl: input.artworkUrl ?? null,
        ...(input.durationMs !== undefined ? { durationMs: input.durationMs } : {}),
        ...(input.isEmbeddable !== undefined ? { isEmbeddable: input.isEmbeddable } : {}),
      },
      create: {
        provider: input.provider,
        providerTrackId: input.providerTrackId,
        title: input.title,
        artist: input.artist,
        artworkUrl: input.artworkUrl ?? null,
        durationMs: input.durationMs ?? null,
        isEmbeddable: input.isEmbeddable ?? true,
      },
    });

    return toTrackDTO(record);
  }
}

export const musicService = new MusicService();
