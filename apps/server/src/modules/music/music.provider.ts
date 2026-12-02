import type { MusicProviderType, MusicSearchResult } from '@listen-together/shared';

export interface MusicProvider {
  readonly providerType: MusicProviderType;
  isConfigured(): boolean;
  search(query: string, limit?: number): Promise<MusicSearchResult[]>;
  getTrackById(providerTrackId: string): Promise<MusicSearchResult | null>;
  resolveUrl(urlOrId: string): Promise<MusicSearchResult | null>;
}
