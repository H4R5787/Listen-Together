import { describe, expect, it } from 'vitest';
import {
  buildKeywordSuggestions,
  getUploadBadge,
  isDirectUrlInput,
} from '../lib/musicHelpers';

describe('musicHelpers', () => {
  it('identifies direct HTTP/HTTPS and YouTube URLs', () => {
    expect(isDirectUrlInput('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toBe(true);
    expect(isDirectUrlInput('youtu.be/dQw4w9WgXcQ')).toBe(true);
    expect(isDirectUrlInput('lofi hip hop')).toBe(false);
  });

  it('builds keyword suggestions combining remote, local, and suffix completions', () => {
    const suggestions = buildKeywordSuggestions({
      query: 'lofi',
      remoteSuggestions: ['lofi sleep', 'unrelated rock'],
      recentKeywords: ['lofi jazz'],
    });
    expect(suggestions[0]).toBe('lofi sleep');
    expect(suggestions).toContain('lofi jazz');
    expect(suggestions).not.toContain('unrelated rock');
    expect(
      buildKeywordSuggestions({
        query: 'https://youtu.be/dQw4w9WgXcQ',
        remoteSuggestions: ['test'],
        recentKeywords: [],
      }),
    ).toHaveLength(0);
  });

  it('distinguishes audio vs video uploaded media badges', () => {
    expect(getUploadBadge({ provider: 'YOUTUBE', providerTrackId: 'dQw4w9WgXcQ' })).toBeNull();
    expect(
      getUploadBadge({
        provider: 'UPLOAD',
        providerTrackId: '11111111-1111-4111-8111-111111111111.mp3',
      }),
    ).toEqual({ label: 'MP3', isVideo: false });
    expect(
      getUploadBadge({
        provider: 'UPLOAD',
        providerTrackId: '11111111-1111-4111-8111-111111111111.mp4',
      }),
    ).toEqual({ label: 'MP4', isVideo: true });
  });
});
