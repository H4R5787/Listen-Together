import type { MusicSearchResult } from '@listen-together/shared';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { AppError } from '../../utils/errors.js';
import type { MusicProvider } from './music.provider.js';

const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const RATE_LIMIT_COOLDOWN_MS = 5 * 60 * 1000;
const DAILY_QUOTA_COOLDOWN_MS = 30 * 60 * 1000;
const WEB_SEARCH_TIMEOUT_MS = 6_000;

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

export function parseDurationTextMs(text: string | undefined): number | null {
  if (!text) return null;
  const parts = text.trim().split(':').map((part) => Number(part));
  if (parts.length < 2 || parts.length > 3 || parts.some((n) => !Number.isInteger(n) || n < 0)) {
    return null;
  }
  const totalSeconds =
    parts.length === 3
      ? parts[0]! * 3600 + parts[1]! * 60 + parts[2]!
      : parts[0]! * 60 + parts[1]!;
  return totalSeconds > 0 ? totalSeconds * 1000 : null;
}

function isQuotaOrRateLimitError(status: number, reason: string | undefined): boolean {
  return (
    status === 429 ||
    reason === 'quotaExceeded' ||
    reason === 'dailyLimitExceeded' ||
    reason === 'rateLimitExceeded' ||
    reason === 'userRateLimitExceeded'
  );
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

interface YouTubeInitialVideoRenderer {
  videoId?: string;
  title?: { runs?: Array<{ text?: string }>; simpleText?: string };
  ownerText?: { runs?: Array<{ text?: string }> };
  longBylineText?: { runs?: Array<{ text?: string }> };
  lengthText?: { simpleText?: string };
  thumbnail?: { thumbnails?: Array<{ url?: string }> };
}

interface YouTubeInitialData {
  contents?: {
    twoColumnSearchResultsRenderer?: {
      primaryContents?: {
        sectionListRenderer?: {
          contents?: Array<{
            itemSectionRenderer?: {
              contents?: Array<{
                videoRenderer?: YouTubeInitialVideoRenderer;
              }>;
            };
          }>;
        };
      };
    };
  };
}

class YouTubeQuotaError extends AppError {
  constructor(
    message: string,
    public readonly cooldownMs: number,
  ) {
    super(429, 'MUSIC_PROVIDER_ERROR', message);
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_match, dec: string) => String.fromCharCode(Number(dec)));
}

function parseWebSearchHtml(html: string, limit: number): MusicSearchResult[] {
  const match = /var ytInitialData = (\{.+?\});<\/script>/.exec(html);
  if (!match?.[1]) return [];

  let data: YouTubeInitialData;
  try {
    data = JSON.parse(match[1]) as YouTubeInitialData;
  } catch {
    return [];
  }

  const sections =
    data.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents ??
    [];
  const seen = new Set<string>();
  const results: MusicSearchResult[] = [];

  for (const section of sections) {
    const items = section.itemSectionRenderer?.contents ?? [];
    for (const entry of items) {
      const video = entry.videoRenderer;
      const id = video?.videoId?.trim();
      if (!id || !VIDEO_ID_REGEX.test(id) || seen.has(id)) continue;

      const title =
        video?.title?.runs?.map((r) => r.text ?? '').join('').trim() ||
        video?.title?.simpleText?.trim() ||
        '';
      if (!title) continue;

      const artist =
        video?.ownerText?.runs?.map((r) => r.text ?? '').join('').trim() ||
        video?.longBylineText?.runs?.map((r) => r.text ?? '').join('').trim() ||
        'YouTube Channel';

      const rawThumb = video?.thumbnail?.thumbnails?.at(-1)?.url?.trim() ?? '';
      const artworkUrl =
        rawThumb && /^https:\/\//i.test(rawThumb)
          ? rawThumb
          : `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

      seen.add(id);
      results.push({
        provider: 'YOUTUBE',
        providerTrackId: id,
        title: decodeHtmlEntities(title),
        artist: decodeHtmlEntities(artist),
        artworkUrl,
        durationMs: parseDurationTextMs(video?.lengthText?.simpleText),
        isEmbeddable: true,
      });

      if (results.length >= limit) {
        return results;
      }
    }
  }

  return results;
}

export class YouTubeMusicProvider implements MusicProvider {
  public readonly providerType = 'YOUTUBE' as const;
  private quotaBlockedUntil = 0;

  constructor(
    private readonly apiKey: string = env.YOUTUBE_API_KEY,
    private readonly regionCode: string = env.YOUTUBE_REGION_CODE,
  ) {}

  clearQuotaCooldown(): void {
    this.quotaBlockedUntil = 0;
  }

  isConfigured(): boolean {
    return this.apiKey.trim().length > 0;
  }

  private async runSearchQuery(query: string, limit: number): Promise<string[]> {
    const searchParams = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      videoEmbeddable: 'true',
      maxResults: String(Math.min(Math.max(limit, 1), 20)),
      q: query,
      key: this.apiKey,
    });

    const region = this.regionCode.trim().toUpperCase();
    if (region.length === 2) {
      searchParams.set('regionCode', region);
    }

    const searchRes = await fetch(`${YOUTUBE_API_BASE}/search?${searchParams.toString()}`);
    const searchJson = (await searchRes.json()) as YouTubeSearchResponse;

    if (!searchRes.ok || searchJson.error) {
      const reason = searchJson.error?.errors?.[0]?.reason;
      const detail = searchJson.error?.message ?? 'YouTube search request failed';
      logger.warn({ status: searchRes.status, reason, detail }, 'YouTube search API error');

      if (isQuotaOrRateLimitError(searchRes.status, reason)) {
        const cooldownMs =
          reason === 'quotaExceeded' || reason === 'dailyLimitExceeded'
            ? DAILY_QUOTA_COOLDOWN_MS
            : RATE_LIMIT_COOLDOWN_MS;
        throw new YouTubeQuotaError(
          'YouTube API search quota exceeded. You can still add songs by pasting a direct YouTube link.',
          cooldownMs,
        );
      }

      if (searchRes.status === 400 || searchRes.status === 403) {
        throw new AppError(502, 'MUSIC_PROVIDER_ERROR', `YouTube API error: ${detail}`);
      }

      throw new AppError(502, 'MUSIC_PROVIDER_ERROR', detail);
    }

    return (searchJson.items ?? [])
      .map((item) => item.id?.videoId)
      .filter((id): id is string => Boolean(id));
  }

  private async fallbackWebSearch(query: string, limit: number): Promise<MusicSearchResult[]> {
    const cappedLimit = Math.min(Math.max(limit, 1), 20);
    const params = new URLSearchParams({ search_query: query, hl: 'en' });
    const region = this.regionCode.trim().toUpperCase();
    if (region.length === 2) {
      params.set('gl', region);
    }

    try {
      const res = await fetch(`https://www.youtube.com/results?${params.toString()}`, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: AbortSignal.timeout(WEB_SEARCH_TIMEOUT_MS),
      });
      if (!res.ok) {
        return [];
      }
      const html = await res.text();
      return parseWebSearchHtml(html, cappedLimit);
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        'YouTube fallback web search failed',
      );
      return [];
    }
  }

  async search(query: string, limit = 12): Promise<MusicSearchResult[]> {
    if (!this.isConfigured()) {
      throw new AppError(
        503,
        'MUSIC_PROVIDER_NOT_CONFIGURED',
        'YouTube Data API key is not configured. Set YOUTUBE_API_KEY in .env or paste a direct YouTube video URL.',
      );
    }

    if (Date.now() < this.quotaBlockedUntil) {
      const fallback = await this.fallbackWebSearch(query, limit);
      if (fallback.length > 0) {
        return fallback;
      }
      throw new AppError(
        429,
        'MUSIC_PROVIDER_ERROR',
        'YouTube API search quota exceeded. You can still add songs by pasting a direct YouTube link.',
      );
    }

    let videoIds: string[];
    try {
      // Run a single search.list call per user search (100 quota units instead of up to 200).
      videoIds = await this.runSearchQuery(query, limit);
    } catch (err) {
      if (err instanceof YouTubeQuotaError) {
        this.quotaBlockedUntil = Date.now() + err.cooldownMs;
        const fallback = await this.fallbackWebSearch(query, limit);
        if (fallback.length > 0) {
          logger.info(
            { count: fallback.length, cooldownMs: err.cooldownMs },
            'Served YouTube search via fallback while API quota cools down',
          );
          return fallback;
        }
        throw err;
      }
      throw err;
    }

    if (videoIds.length === 0) return [];

    // Fetch exact duration, embeddability, and region restriction (costs only 1 quota unit total).
    try {
      return await this.fetchVideosMetadata(videoIds);
    } catch (err) {
      if (err instanceof YouTubeQuotaError) {
        this.quotaBlockedUntil = Date.now() + err.cooldownMs;
        return this.fallbackWebSearch(query, limit);
      }
      throw err;
    }
  }

  async getTrackById(providerTrackId: string): Promise<MusicSearchResult | null> {
    if (!VIDEO_ID_REGEX.test(providerTrackId)) return null;

    if (this.isConfigured() && Date.now() >= this.quotaBlockedUntil) {
      try {
        const results = await this.fetchVideosMetadata([providerTrackId]);
        if (results[0]) return results[0];
      } catch (err) {
        if (!(err instanceof YouTubeQuotaError)) {
          throw err;
        }
        this.quotaBlockedUntil = Date.now() + err.cooldownMs;
      }
    }

    // Fallback to official YouTube oEmbed when API key is unset or quota is exhausted.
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
      const reason = json.error?.errors?.[0]?.reason;
      const detail = json.error?.message ?? 'Failed to fetch YouTube video metadata';
      if (isQuotaOrRateLimitError(res.status, reason)) {
        const cooldownMs =
          reason === 'quotaExceeded' || reason === 'dailyLimitExceeded'
            ? DAILY_QUOTA_COOLDOWN_MS
            : RATE_LIMIT_COOLDOWN_MS;
        throw new YouTubeQuotaError(
          'YouTube API quota exceeded. You can still add songs by pasting a direct YouTube link.',
          cooldownMs,
        );
      }
      throw new AppError(502, 'MUSIC_PROVIDER_ERROR', detail);
    }

    const region = this.regionCode.trim().toUpperCase();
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
        region.length === 2 &&
        ((blockedRegions && blockedRegions.includes(region)) ||
          (allowedRegions && !allowedRegions.includes(region)));

      if (!isPublic || isRegionBlocked) continue;

      const thumb =
        item.snippet?.thumbnails?.high?.url ??
        item.snippet?.thumbnails?.medium?.url ??
        item.snippet?.thumbnails?.default?.url ??
        `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;

      results.push({
        provider: 'YOUTUBE',
        providerTrackId: id,
        title: decodeHtmlEntities(item.snippet?.title ?? 'Untitled Track'),
        artist: decodeHtmlEntities(item.snippet?.channelTitle ?? 'Unknown Artist'),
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
