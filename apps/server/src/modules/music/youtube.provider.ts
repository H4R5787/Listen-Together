import type { MusicSearchResult } from '@listen-together/shared';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { AppError } from '../../utils/errors.js';
import type { MusicProvider } from './music.provider.js';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

export function parseIso8601DurationMs(iso: string | undefined): number | null {
  if (!iso) return null;
  const match = /^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i.exec(iso.trim());
  if (!match) return null;
  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);
  const totalSeconds = days * 86400 + hours * 3600 + minutes * 60 + seconds;
  return totalSeconds > 0 ? totalSeconds * 1000 : null;
}

export function extractYouTubeVideoId(input: string): string | null {
  const trimmed = input.trim();
  if (VIDEO_ID_REGEX.test(trimmed)) return trimmed;

  try {
    const url = new URL(trimmed);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();

    if (host === 'youtu.be') {
      const candidate = url.pathname.split('/').filter(Boolean)[0];
      return candidate && VIDEO_ID_REGEX.test(candidate) ? candidate : null;
    }

    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      const v = url.searchParams.get('v');
      if (v && VIDEO_ID_REGEX.test(v)) return v;

      const parts = url.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'v') && parts[1]) {
        return VIDEO_ID_REGEX.test(parts[1]) ? parts[1] : null;
      }
    }
  } catch {
    return null;
  }

  return null;
}

interface YouTubeSearchResponse {
  items?: Array<{
    id?: { videoId?: string };
    snippet?: {
      title?: string;
      channelTitle?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
  }>;
  error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> };
}

interface YouTubeVideosResponse {
  items?: Array<{
    id?: string;
    snippet?: {
      title?: string;
      channelTitle?: string;
      thumbnails?: {
        high?: { url?: string };
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
    contentDetails?: {
      duration?: string;
      regionRestriction?: {
        blocked?: string[];
        allowed?: string[];
      };
    };
    status?: {
      embeddable?: boolean;
      privacyStatus?: string;
    };
  }>;
  error?: { code?: number; message?: string; errors?: Array<{ reason?: string }> };
}

interface YouTubeOEmbedResponse {
  title?: string;
  author_name?: string;
  thumbnail_url?: string;
}

export class YouTubeMusicProvider implements MusicProvider {
  public readonly providerType = 'YOUTUBE' as const;

  constructor(
    private readonly apiKey: string = env.YOUTUBE_API_KEY,
    private readonly regionCode: string = env.YOUTUBE_REGION_CODE,
  ) {}

  isConfigured(): boolean {
    return this.apiKey.trim().length > 0;
  }

  async search(query: string, limit = 12): Promise<MusicSearchResult[]> {
    if (!this.isConfigured()) {
      throw new AppError(
        503,
        'MUSIC_PROVIDER_NOT_CONFIGURED',
        'YouTube Data API key is not configured. Set YOUTUBE_API_KEY in .env or paste a direct YouTube video URL.',
      );
    }

    const searchParams = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      videoEmbeddable: 'true',
      videoSyndicated: 'true',
      maxResults: String(Math.min(Math.max(limit, 1), 20)),
      q: query,
      regionCode: this.regionCode,
      key: this.apiKey,
    });

    const searchRes = await fetch(`${YOUTUBE_API_BASE}/search?${searchParams.toString()}`);
    const searchJson = (await searchRes.json()) as YouTubeSearchResponse;

    if (!searchRes.ok || searchJson.error) {
      const reason = searchJson.error?.errors?.[0]?.reason;
      const msg = searchJson.error?.message ?? 'YouTube search request failed';
      logger.warn({ status: searchRes.status, reason, msg }, 'YouTube search API error');

      if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
        throw new AppError(
          429,
          'MUSIC_PROVIDER_ERROR',
          'YouTube API daily search quota exceeded. You can still add songs by pasting a direct YouTube link.',
        );
      }

      if (searchRes.status === 400 || searchRes.status === 403) {
        throw new AppError(502, 'MUSIC_PROVIDER_ERROR', `YouTube API error: ${msg}`);
      }

      throw new AppError(502, 'MUSIC_PROVIDER_ERROR', msg);
    }

    const videoIds = (searchJson.items ?? [])
      .map((item) => item.id?.videoId)
      .filter((id): id is string => Boolean(id));

    if (videoIds.length === 0) return [];

    // Fetch exact duration, embeddability, and region restriction (costs only 1 quota unit total).
    return this.fetchVideosMetadata(videoIds);
  }

  async getTrackById(providerTrackId: string): Promise<MusicSearchResult | null> {
    if (!VIDEO_ID_REGEX.test(providerTrackId)) return null;

    if (this.isConfigured()) {
      const results = await this.fetchVideosMetadata([providerTrackId]);
      return results[0] ?? null;
    }

    // Fallback to official YouTube oEmbed when API key is not configured.
    return this.fetchOEmbed(providerTrackId);
  }

  async resolveUrl(urlOrId: string): Promise<MusicSearchResult | null> {
    const videoId = extractYouTubeVideoId(urlOrId);
    if (!videoId) return null;
    return this.getTrackById(videoId);
  }

  private async fetchVideosMetadata(videoIds: string[]): Promise<MusicSearchResult[]> {
    const params = new URLSearchParams({
      part: 'snippet,contentDetails,status',
      id: videoIds.join(','),
      key: this.apiKey,
    });

    const res = await fetch(`${YOUTUBE_API_BASE}/videos?${params.toString()}`);
    const json = (await res.json()) as YouTubeVideosResponse;

    if (!res.ok || json.error) {
      throw new AppError(
        502,
        'MUSIC_PROVIDER_ERROR',
        json.error?.message ?? 'Failed to fetch YouTube video metadata',
      );
    }

    const results: MusicSearchResult[] = [];
    for (const item of json.items ?? []) {
      const id = item.id;
      if (!id) continue;

      const isEmbeddable = item.status?.embeddable !== false;
      const isPublic =
        item.status?.privacyStatus === 'public' || item.status?.privacyStatus === 'unlisted';

      const blockedRegions = item.contentDetails?.regionRestriction?.blocked;
      const allowedRegions = item.contentDetails?.regionRestriction?.allowed;
      const isRegionBlocked =
        (blockedRegions && blockedRegions.includes(this.regionCode)) ||
        (allowedRegions && !allowedRegions.includes(this.regionCode));

      if (!isPublic || isRegionBlocked) continue;

      const thumb =
        item.snippet?.thumbnails?.high?.url ??
        item.snippet?.thumbnails?.medium?.url ??
        item.snippet?.thumbnails?.default?.url ??
        `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

      results.push({
        provider: 'YOUTUBE',
        providerTrackId: id,
        title: item.snippet?.title ?? 'Untitled Track',
        artist: item.snippet?.channelTitle ?? 'Unknown Artist',
        artworkUrl: thumb,
        durationMs: parseIso8601DurationMs(item.contentDetails?.duration),
        isEmbeddable,
      });
    }

    return results.filter((item) => item.isEmbeddable);
  }

  private async fetchOEmbed(videoId: string): Promise<MusicSearchResult | null> {
    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;

    const res = await fetch(oembedUrl);
    if (!res.ok) {
      return null;
    }

    const data = (await res.json()) as YouTubeOEmbedResponse;
    return {
      provider: 'YOUTUBE',
      providerTrackId: videoId,
      title: data.title ?? 'YouTube Track',
      artist: data.author_name ?? 'YouTube Channel',
      artworkUrl: data.thumbnail_url ?? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      durationMs: null,
      isEmbeddable: true,
    };
  }
}
