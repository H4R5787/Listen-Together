import { createHash } from 'node:crypto';
import type { MusicProviderType, MusicSearchResult, TrackDTO } from '@listen-together/shared';
import type { Redis } from 'ioredis';
import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';
import type { MusicProvider } from './music.provider.js';
import { extractYouTubeVideoId, YouTubeMusicProvider } from './youtube.provider.js';

const CURATED_MUSIC_KEYWORDS = [
  'lofi hip hop beats',
  'lofi chill study music',
  'synthwave retro mix',
  'acoustic guitar covers',
  'chillhop instrumental',
  'ambient focus music',
  'bollywood lofi remix',
  'arijit singh hits',
  'english pop hits',
  'indie chill playlist',
  'late night jazz',
  'piano relaxation',
  'workout phonk mix',
  'edm festival mix',
  '90s rock classics',
  'kpop dance hits',
  'hip hop instrumentals',
  'deep house sunset',
  'classical study music',
  'rain sounds chill',
];

const KEYWORD_MODIFIERS = ['song', 'songs', 'music', 'lyrics', 'lofi', 'remix'];

export function toTrackDTO(track: {
  id: string;
  provider: MusicProviderType;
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
  private readonly memoryCache = new Map<string, { value: unknown; expiresAt: number }>();

  constructor(
    private readonly provider: MusicProvider = new YouTubeMusicProvider(),
    private redis: Redis | null = null,
  ) {}

  setRedis(redis: Redis): void {
    this.redis = redis;
  }

  private getMemoryCache<T>(key: string): T | null {
    const entry = this.memoryCache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.memoryCache.delete(key);
      return null;
    }
    return entry.value as T;
  }

  private setMemoryCache(key: string, value: unknown, ttlSeconds: number): void {
    this.memoryCache.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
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
    } else {
      const cached = this.getMemoryCache<MusicSearchResult[]>(cacheKey);
      if (cached) return cached;
    }

    const results = await this.provider.search(query.trim(), limit);

    if (results.length > 0) {
      if (this.redis) {
        await this.redis.set(
          cacheKey,
          JSON.stringify(results),
          'EX',
          env.YOUTUBE_SEARCH_CACHE_TTL_SECONDS,
        );
      } else {
        this.setMemoryCache(cacheKey, results, env.YOUTUBE_SEARCH_CACHE_TTL_SECONDS);
      }
    }

    return results;
  }

  async suggestKeywords(
    query: string,
    limit = 8,
    options?: { hl?: string; gl?: string },
  ): Promise<string[]> {
    const trimmed = query.trim();
    if (!trimmed || extractYouTubeVideoId(trimmed)) {
      return [];
    }

    const hl = options?.hl && /^[a-z]{2}$/i.test(options.hl) ? options.hl.toLowerCase() : 'en';
    const fallbackGl =
      env.YOUTUBE_REGION_CODE && /^[a-z]{2}$/i.test(env.YOUTUBE_REGION_CODE)
        ? env.YOUTUBE_REGION_CODE.toUpperCase()
        : 'US';
    const gl = options?.gl && /^[a-z]{2}$/i.test(options.gl) ? options.gl.toUpperCase() : fallbackGl;

    const cappedLimit = Math.min(Math.max(limit, 1), 12);
    const normalized = trimmed.toLowerCase();
    const isAsciiLatinQuery = /^[a-z0-9\s.'-]+$/i.test(trimmed);
    const cacheKey = `lt:music:suggest:${createHash('sha1')
      .update(`${normalized}:${cappedLimit}:${hl}:${gl}`)
      .digest('hex')}`;

    if (this.redis) {
      const cached = await this.redis.get(cacheKey).catch(() => null);
      if (cached) {
        return JSON.parse(cached) as string[];
      }
    } else {
      const cached = this.getMemoryCache<string[]>(cacheKey);
      if (cached) return cached;
    }

    const seen = new Set<string>();
    const suggestions: string[] = [];
    const pushUnique = (candidate: string) => {
      const clean = candidate.replace(/\s+/g, ' ').trim();
      if (!clean || clean.length > 100) return;
      if (isAsciiLatinQuery && !/[a-zA-Z0-9]/.test(clean)) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      suggestions.push(clean);
    };

    try {
      const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=${hl}&gl=${gl}&q=${encodeURIComponent(trimmed)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(2200) });
      if (res.ok) {
        const data = (await res.json()) as unknown;
        if (Array.isArray(data) && Array.isArray(data[1])) {
          const remoteItems = data[1].filter((item): item is string => typeof item === 'string');
          // Prioritize items containing the typed prefix or music terms
          const ordered = [
            ...remoteItems.filter((s) => s.toLowerCase().startsWith(normalized)),
            ...remoteItems.filter((s) => !s.toLowerCase().startsWith(normalized)),
          ];
          for (const item of ordered) {
            pushUnique(item);
            if (suggestions.length >= cappedLimit) break;
          }
        }
      }
    } catch {
      // Fall back smoothly to local keyword completions if remote suggest is unavailable
    }

    if (suggestions.length < cappedLimit) {
      for (const kw of CURATED_MUSIC_KEYWORDS) {
        const lowerKw = kw.toLowerCase();
        if (lowerKw.startsWith(normalized) || lowerKw.includes(normalized)) {
          pushUnique(kw);
          if (suggestions.length >= cappedLimit) break;
        }
      }
    }

    if (suggestions.length < cappedLimit) {
      for (const suffix of KEYWORD_MODIFIERS) {
        if (!normalized.includes(suffix)) {
          pushUnique(`${trimmed} ${suffix}`);
          if (suggestions.length >= cappedLimit) break;
        }
      }
    }

    if (suggestions.length > 0) {
      if (this.redis) {
        await this.redis.set(cacheKey, JSON.stringify(suggestions), 'EX', 600).catch(() => undefined);
      } else {
        this.setMemoryCache(cacheKey, suggestions, 600);
      }
    }

    return suggestions;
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
    } else {
      const cached = this.getMemoryCache<MusicSearchResult>(cacheKey);
      if (cached) return cached;
    }

    const result = await this.provider.resolveUrl(videoId);
    if (result) {
      if (this.redis) {
        await this.redis.set(cacheKey, JSON.stringify(result), 'EX', 3600);
      } else {
        this.setMemoryCache(cacheKey, result, 3600);
      }
    }

    return result;
  }

  async upsertTrack(input: {
    provider: MusicProviderType;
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
