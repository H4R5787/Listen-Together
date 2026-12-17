import { isAllowedGiphyStickerUrl, type GiphyStickerDTO } from '@listen-together/shared';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';

interface GiphyImageRendition {
  url?: string;
  webp?: string;
  width?: string;
  height?: string;
}

interface GiphyApiStickerItem {
  id?: string;
  title?: string;
  images?: {
    fixed_height_small?: GiphyImageRendition;
    fixed_height_downsampled?: GiphyImageRendition;
    fixed_height?: GiphyImageRendition;
    original?: GiphyImageRendition;
  };
}

interface GiphyApiResponse {
  data?: GiphyApiStickerItem[];
  meta?: {
    status?: number;
    msg?: string;
  };
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const GIPHY_TIMEOUT_MS = 8_000;

function pickGiphyImageUrl(rendition: GiphyImageRendition | undefined): string | null {
  if (!rendition) return null;
  const candidate = rendition.webp || rendition.url;
  if (!candidate) return null;
  const httpsUrl = candidate.replace(/^http:\/\//i, 'https://');
  return isAllowedGiphyStickerUrl(httpsUrl) ? httpsUrl : null;
}

function normalizeStickerItem(item: GiphyApiStickerItem): GiphyStickerDTO | null {
  const id = typeof item.id === 'string' ? item.id.trim() : '';
  if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return null;

  const previewUrl =
    pickGiphyImageUrl(item.images?.fixed_height_downsampled) ??
    pickGiphyImageUrl(item.images?.fixed_height_small) ??
    pickGiphyImageUrl(item.images?.fixed_height) ??
    pickGiphyImageUrl(item.images?.original);

  const url =
    pickGiphyImageUrl(item.images?.fixed_height) ??
    pickGiphyImageUrl(item.images?.fixed_height_downsampled) ??
    pickGiphyImageUrl(item.images?.original) ??
    previewUrl;

  if (!previewUrl || !url) return null;

  const widthRaw = Number(item.images?.fixed_height?.width ?? item.images?.original?.width);
  const heightRaw = Number(item.images?.fixed_height?.height ?? item.images?.original?.height);

  return {
    id,
    title: (item.title ?? 'GIPHY Sticker').trim().slice(0, 100) || 'GIPHY Sticker',
    previewUrl,
    url,
    width: Number.isFinite(widthRaw) && widthRaw > 0 ? Math.round(widthRaw) : undefined,
    height: Number.isFinite(heightRaw) && heightRaw > 0 ? Math.round(heightRaw) : undefined,
  };
}

export class StickersService {
  private readonly cache = new Map<string, { expiresAt: number; items: GiphyStickerDTO[] }>();

  getStatus(): { configured: boolean } {
    return {
      configured: Boolean(env.GIPHY_API_KEY.trim()),
    };
  }

  private getApiKeyOrThrow(): string {
    const apiKey = env.GIPHY_API_KEY.trim();
    if (!apiKey) {
      throw new AppError(
        503,
        'STICKER_PROVIDER_NOT_CONFIGURED',
        'GIPHY stickers are not configured yet. Add GIPHY_API_KEY in server environment settings.',
      );
    }
    return apiKey;
  }

  private async fetchGiphyStickers(
    endpoint: 'trending' | 'search',
    params: Record<string, string>,
  ): Promise<GiphyStickerDTO[]> {
    const cacheKey = `${endpoint}:${JSON.stringify(params)}`;
    const now = Date.now();
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.items;
    }

    const apiKey = this.getApiKeyOrThrow();
    const searchParams = new URLSearchParams({
      api_key: apiKey,
      rating: 'pg-13',
      ...params,
    });

    const response = await fetch(`https://api.giphy.com/v1/stickers/${endpoint}?${searchParams.toString()}`, {
      signal: AbortSignal.timeout(GIPHY_TIMEOUT_MS),
    });

    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new AppError(502, 'INTERNAL_ERROR', 'GIPHY API key was rejected by GIPHY.');
      }
      if (response.status === 429) {
        throw new AppError(429, 'RATE_LIMITED', 'GIPHY rate limit reached. Please wait a moment.');
      }
      throw new AppError(502, 'INTERNAL_ERROR', 'Unable to fetch stickers from GIPHY right now.');
    }

    const json = (await response.json()) as GiphyApiResponse;
    const items = (json.data ?? [])
      .map(normalizeStickerItem)
      .filter((item): item is GiphyStickerDTO => item !== null);

    this.cache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, items });
    return items;
  }

  async getTrending(limit = 24): Promise<GiphyStickerDTO[]> {
    return this.fetchGiphyStickers('trending', {
      limit: String(Math.min(Math.max(limit, 1), 32)),
    });
  }

  async search(query: string, limit = 24): Promise<GiphyStickerDTO[]> {
    return this.fetchGiphyStickers('search', {
      q: query.trim(),
      limit: String(Math.min(Math.max(limit, 1), 32)),
      lang: 'en',
    });
  }
}

export const stickersService = new StickersService();
