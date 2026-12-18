import type { TrackDTO } from '@listen-together/shared';

export const ACCEPTED_MEDIA_TYPES = '.mp3,.mp4,.m4a,.wav,.ogg,.webm,audio/*,video/mp4,video/webm';

export const LOCAL_POPULAR_KEYWORDS = [
  'lofi hip hop beats',
  'lofi chill study music',
  'synthwave retro mix',
  'acoustic guitar covers',
  'bollywood lofi remix',
  'arijit singh hits',
  'english pop hits',
  'indie chill playlist',
  'late night jazz',
  'piano relaxation',
  'workout phonk mix',
  'edm festival mix',
  'kpop dance hits',
  'deep house sunset',
];

export function isDirectUrlInput(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.includes('youtu.be/') ||
    lower.includes('youtube.com/')
  );
}

export function buildKeywordSuggestions(params: {
  query: string;
  remoteSuggestions: string[];
  recentKeywords: string[];
  extraPool?: string[];
  enabled?: boolean;
}): string[] {
  const enabled = params.enabled ?? true;
  const trimmed = params.query.trim();
  const lower = trimmed.toLowerCase();
  if (!enabled || !trimmed || isDirectUrlInput(trimmed)) return [];

  const seen = new Set<string>();
  const combined: string[] = [];
  const push = (candidate: string) => {
    const clean = candidate.replace(/\s+/g, ' ').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    combined.push(clean);
  };

  for (const kw of params.remoteSuggestions) {
    if (kw.toLowerCase().includes(lower)) {
      push(kw);
    }
    if (combined.length >= 7) break;
  }

  if (combined.length < 7) {
    const localPool = [
      ...params.recentKeywords,
      ...(params.extraPool ?? []),
      ...LOCAL_POPULAR_KEYWORDS,
    ];
    for (const item of localPool) {
      if (item.toLowerCase().includes(lower)) {
        push(item);
        if (combined.length >= 7) break;
      }
    }
  }

  if (combined.length < 6) {
    for (const suffix of ['song', 'songs', 'music', 'lyrics', 'lofi', 'remix']) {
      if (!lower.includes(suffix)) {
        push(`${trimmed} ${suffix}`);
        if (combined.length >= 6) break;
      }
    }
  }

  return combined;
}

export function getUploadBadge(
  track: Pick<TrackDTO, 'provider' | 'providerTrackId'>,
): { label: string; isVideo: boolean } | null {
  if (track.provider !== 'UPLOAD') return null;
  const dot = track.providerTrackId.lastIndexOf('.');
  const ext = dot >= 0 ? track.providerTrackId.slice(dot + 1).toLowerCase() : 'file';
  return {
    label: ext.toUpperCase(),
    isVideo: ext === 'mp4' || ext === 'webm',
  };
}

export function detectClientMediaDurationMs(file: File): Promise<number | null> {
  if (typeof window === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let settled = false;
    const objectUrl = URL.createObjectURL(file);
    const media = document.createElement('video');
    media.preload = 'metadata';

    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      media.onloadedmetadata = null;
      media.onerror = null;
      media.removeAttribute('src');
      URL.revokeObjectURL(objectUrl);
      resolve(value);
    };

    const timeoutId = window.setTimeout(() => finish(null), 1500);

    media.onloadedmetadata = () => {
      const duration = media.duration;
      if (Number.isFinite(duration) && duration > 0) {
        finish(Math.round(duration * 1000));
      } else {
        finish(null);
      }
    };

    media.onerror = () => finish(null);

    try {
      media.src = objectUrl;
    } catch {
      finish(null);
    }
  });
}
