import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  MusicProviderType,
  SavedPlaylistDTO,
  SavedPlaylistTrackDTO,
  TrackDTO,
} from '@listen-together/shared';
import { env } from '../../config/env.js';
import { storagePaths } from '../../config/storage.js';
import { isUsingPostgres, prisma, type SavedPlaylistWithTracks } from '../../db/prisma.js';
import { AppError } from '../../utils/errors.js';
import { mediaService } from '../music/media.service.js';

const MAX_PLAYLISTS_PER_USER = 50;
const MAX_TRACKS_PER_PLAYLIST = 100;

const DATA_DIR = storagePaths.dataDir;
const PLAYLISTS_FILE = storagePaths.playlistsFile;

export interface PlaylistTrackInput {
  provider: MusicProviderType;
  providerTrackId: string;
  title: string;
  artist: string;
  artworkUrl?: string | null;
  durationMs?: number | null;
  isEmbeddable?: boolean;
}

interface StoredPlaylistFileData {
  playlists: SavedPlaylistDTO[];
}

function toSavedPlaylistDTO(row: SavedPlaylistWithTracks): SavedPlaylistDTO {
  const tracks: SavedPlaylistTrackDTO[] = row.tracks.map((item) => ({
    id: item.id,
    playlistId: item.playlistId,
    position: item.position,
    addedAt: item.addedAt.toISOString(),
    track: {
      id: item.track.id,
      provider: item.track.provider,
      providerTrackId: item.track.providerTrackId,
      title: item.track.title,
      artist: item.track.artist,
      artworkUrl: item.track.artworkUrl,
      durationMs: item.track.durationMs,
      isEmbeddable: item.track.isEmbeddable,
    },
  }));

  return {
    id: row.id,
    ownerId: row.ownerId,
    name: row.name,
    description: row.description,
    trackCount: tracks.length,
    tracks,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PlaylistService {
  private readonly fallbackPlaylists = new Map<string, SavedPlaylistDTO>();
  private fallbackLoaded = false;
  private writeQueue: Promise<void> = Promise.resolve();

  private async ensureFallbackLoaded(): Promise<void> {
    if (this.fallbackLoaded) return;
    this.fallbackLoaded = true;
    if (env.IS_TEST) return;

    try {
      const raw = await readFile(PLAYLISTS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as StoredPlaylistFileData;
      if (Array.isArray(parsed?.playlists)) {
        for (const pl of parsed.playlists) {
          if (pl && typeof pl.id === 'string' && typeof pl.ownerId === 'string') {
            this.fallbackPlaylists.set(pl.id, pl);
          }
        }
      }
    } catch {
      // No saved file yet
    }
  }

  private async persistFallback(): Promise<void> {
    if (env.IS_TEST) return;
    const snapshot = JSON.stringify({
      playlists: Array.from(this.fallbackPlaylists.values()),
    });

    this.writeQueue = this.writeQueue.then(async () => {
      await mkdir(DATA_DIR, { recursive: true });
      const tmpPath = path.resolve(DATA_DIR, `playlists.${randomUUID()}.tmp`);
      if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
        throw new Error('Invalid temp playlist path');
      }
      await writeFile(tmpPath, snapshot, 'utf8');
      await rename(tmpPath, PLAYLISTS_FILE);
    });

    await this.writeQueue;
  }

  private shouldUsePostgresModel(): boolean {
    return isUsingPostgres() && Boolean(prisma.savedPlaylist) && Boolean(prisma.savedPlaylistTrack);
  }

  private buildTrackDto(input: PlaylistTrackInput): TrackDTO {
    return {
      id: randomUUID(),
      provider: input.provider,
      providerTrackId: input.providerTrackId,
      title: input.title.trim(),
      artist: input.artist.trim(),
      artworkUrl: input.artworkUrl ?? null,
      durationMs: input.durationMs ?? null,
      isEmbeddable: input.isEmbeddable ?? true,
    };
  }

  clearMemoryForTest(): void {
    this.fallbackPlaylists.clear();
    this.fallbackLoaded = true;
  }

  async listUserPlaylists(ownerId: string): Promise<SavedPlaylistDTO[]> {
    if (this.shouldUsePostgresModel()) {
      try {
        const rows = await prisma.savedPlaylist!.findMany({
          where: { ownerId },
          include: {
            tracks: {
              include: { track: true },
              orderBy: { position: 'asc' },
            },
          },
          orderBy: { updatedAt: 'desc' },
        });
        return rows.map(toSavedPlaylistDTO);
      } catch {
        // Fall through to fallback store if external Postgres schema is behind
      }
    }

    await this.ensureFallbackLoaded();
    return Array.from(this.fallbackPlaylists.values())
      .filter((p) => p.ownerId === ownerId)
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  }

  async getOwnedPlaylist(ownerId: string, playlistId: string): Promise<SavedPlaylistDTO> {
    if (this.shouldUsePostgresModel()) {
      try {
        const row = await prisma.savedPlaylist!.findUnique({
          where: { id: playlistId },
          include: {
            tracks: {
              include: { track: true },
              orderBy: { position: 'asc' },
            },
          },
        });
        if (!row) {
          throw new AppError(404, 'NOT_FOUND', 'Playlist not found');
        }
        if (row.ownerId !== ownerId) {
          throw new AppError(403, 'FORBIDDEN', 'You do not have access to this playlist');
        }
        return toSavedPlaylistDTO(row);
      } catch (err) {
        if (err instanceof AppError) throw err;
      }
    }

    await this.ensureFallbackLoaded();
    const playlist = this.fallbackPlaylists.get(playlistId);
    if (!playlist) {
      throw new AppError(404, 'NOT_FOUND', 'Playlist not found');
    }
    if (playlist.ownerId !== ownerId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this playlist');
    }
    return playlist;
  }

  async createPlaylist(
    ownerId: string,
    input: { name: string; description?: string | null; tracks?: PlaylistTrackInput[] },
  ): Promise<SavedPlaylistDTO> {
    const existingList = await this.listUserPlaylists(ownerId);
    if (existingList.length >= MAX_PLAYLISTS_PER_USER) {
      throw new AppError(
        400,
        'INVALID_INPUT',
        `You can save up to ${MAX_PLAYLISTS_PER_USER} playlists per account.`,
      );
    }

    const cleanName = input.name.trim();
    const cleanDescription = input.description?.trim() ? input.description.trim() : null;
    const uniqueInputs: PlaylistTrackInput[] = [];
    const seenKeys = new Set<string>();
    for (const track of input.tracks ?? []) {
      const key = `${track.provider}:${track.providerTrackId}`;
      if (!seenKeys.has(key) && uniqueInputs.length < MAX_TRACKS_PER_PLAYLIST) {
        if (track.provider === 'UPLOAD') {
          await mediaService.retainMediaForAccount(track.providerTrackId, ownerId);
        }
        seenKeys.add(key);
        uniqueInputs.push(track);
      }
    }

    if (this.shouldUsePostgresModel()) {
      try {
        const created = await prisma.savedPlaylist!.create({
          data: {
            ownerId,
            name: cleanName,
            description: cleanDescription,
          },
        });
        for (let i = 0; i < uniqueInputs.length; i += 1) {
          const item = uniqueInputs[i]!;
          const track = await prisma.track.upsert({
            where: {
              provider_providerTrackId: {
                provider: item.provider,
                providerTrackId: item.providerTrackId,
              },
            },
            create: {
              provider: item.provider,
              providerTrackId: item.providerTrackId,
              title: item.title.trim(),
              artist: item.artist.trim(),
              artworkUrl: item.artworkUrl ?? null,
              durationMs: item.durationMs ?? null,
              isEmbeddable: item.isEmbeddable ?? true,
            },
            update: {
              title: item.title.trim(),
              artist: item.artist.trim(),
              artworkUrl: item.artworkUrl ?? null,
              durationMs: item.durationMs ?? null,
            },
          });
          await prisma.savedPlaylistTrack!.create({
            data: {
              playlistId: created.id,
              trackId: track.id,
              position: i + 1,
            },
          });
        }
        return await this.getOwnedPlaylist(ownerId, created.id);
      } catch {
        // Fall through to fallback store
      }
    }

    await this.ensureFallbackLoaded();
    const nowIso = new Date().toISOString();
    const playlistId = randomUUID();
    const tracks: SavedPlaylistTrackDTO[] = uniqueInputs.map((item, idx) => ({
      id: randomUUID(),
      playlistId,
      position: idx + 1,
      addedAt: nowIso,
      track: this.buildTrackDto(item),
    }));

    const playlist: SavedPlaylistDTO = {
      id: playlistId,
      ownerId,
      name: cleanName,
      description: cleanDescription,
      trackCount: tracks.length,
      tracks,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.fallbackPlaylists.set(playlistId, playlist);
    await this.persistFallback();
    return playlist;
  }

  async updatePlaylist(
    ownerId: string,
    playlistId: string,
    input: { name?: string; description?: string | null },
  ): Promise<SavedPlaylistDTO> {
    const existing = await this.getOwnedPlaylist(ownerId, playlistId);
    const nextName = input.name !== undefined ? input.name.trim() : existing.name;
    const nextDescription =
      input.description !== undefined
        ? input.description?.trim()
          ? input.description.trim()
          : null
        : existing.description;

    if (this.shouldUsePostgresModel()) {
      try {
        await prisma.savedPlaylist!.update({
          where: { id: playlistId },
          data: {
            name: nextName,
            description: nextDescription,
            updatedAt: new Date(),
          },
        });
        return await this.getOwnedPlaylist(ownerId, playlistId);
      } catch {
        // Fall through
      }
    }

    await this.ensureFallbackLoaded();
    const updated: SavedPlaylistDTO = {
      ...existing,
      name: nextName,
      description: nextDescription,
      updatedAt: new Date().toISOString(),
    };
    this.fallbackPlaylists.set(playlistId, updated);
    await this.persistFallback();
    return updated;
  }

  async deletePlaylist(ownerId: string, playlistId: string): Promise<{ deleted: boolean }> {
    await this.getOwnedPlaylist(ownerId, playlistId);

    if (this.shouldUsePostgresModel()) {
      try {
        await prisma.savedPlaylist!.delete({ where: { id: playlistId } });
        return { deleted: true };
      } catch {
        // Fall through
      }
    }

    await this.ensureFallbackLoaded();
    this.fallbackPlaylists.delete(playlistId);
    await this.persistFallback();
    return { deleted: true };
  }

  async addTracksToPlaylist(
    ownerId: string,
    playlistId: string,
    inputs: PlaylistTrackInput[],
  ): Promise<{ playlist: SavedPlaylistDTO; addedCount: number }> {
    const existing = await this.getOwnedPlaylist(ownerId, playlistId);
    const existingKeys = new Set(
      existing.tracks.map((item) => `${item.track.provider}:${item.track.providerTrackId}`),
    );

    const toAdd: PlaylistTrackInput[] = [];
    for (const input of inputs) {
      const key = `${input.provider}:${input.providerTrackId}`;
      if (existingKeys.has(key)) continue;
      if (existing.tracks.length + toAdd.length >= MAX_TRACKS_PER_PLAYLIST) {
        if (toAdd.length === 0) {
          throw new AppError(
            400,
            'INVALID_INPUT',
            `Playlists can hold up to ${MAX_TRACKS_PER_PLAYLIST} tracks.`,
          );
        }
        break;
      }
      if (input.provider === 'UPLOAD') {
        await mediaService.retainMediaForAccount(input.providerTrackId, ownerId);
      }
      existingKeys.add(key);
      toAdd.push(input);
    }

    if (toAdd.length === 0) {
      return { playlist: existing, addedCount: 0 };
    }

    if (this.shouldUsePostgresModel()) {
      try {
        let nextPos =
          existing.tracks.reduce((max, item) => Math.max(max, item.position), 0) + 1;
        for (const item of toAdd) {
          const track = await prisma.track.upsert({
            where: {
              provider_providerTrackId: {
                provider: item.provider,
                providerTrackId: item.providerTrackId,
              },
            },
            create: {
              provider: item.provider,
              providerTrackId: item.providerTrackId,
              title: item.title.trim(),
              artist: item.artist.trim(),
              artworkUrl: item.artworkUrl ?? null,
              durationMs: item.durationMs ?? null,
              isEmbeddable: item.isEmbeddable ?? true,
            },
            update: {
              title: item.title.trim(),
              artist: item.artist.trim(),
              artworkUrl: item.artworkUrl ?? null,
              durationMs: item.durationMs ?? null,
            },
          });
          await prisma.savedPlaylistTrack!.create({
            data: {
              playlistId,
              trackId: track.id,
              position: nextPos,
            },
          });
          nextPos += 1;
        }
        await prisma.savedPlaylist!.update({
          where: { id: playlistId },
          data: { updatedAt: new Date() },
        });
        const refreshed = await this.getOwnedPlaylist(ownerId, playlistId);
        return { playlist: refreshed, addedCount: toAdd.length };
      } catch {
        // Fall through
      }
    }

    await this.ensureFallbackLoaded();
    const nowIso = new Date().toISOString();
    let nextPos = existing.tracks.reduce((max, item) => Math.max(max, item.position), 0) + 1;
    const appended: SavedPlaylistTrackDTO[] = toAdd.map((item) => {
      const entry: SavedPlaylistTrackDTO = {
        id: randomUUID(),
        playlistId,
        position: nextPos,
        addedAt: nowIso,
        track: this.buildTrackDto(item),
      };
      nextPos += 1;
      return entry;
    });

    const nextTracks = [...existing.tracks, ...appended];
    const updated: SavedPlaylistDTO = {
      ...existing,
      tracks: nextTracks,
      trackCount: nextTracks.length,
      updatedAt: nowIso,
    };
    this.fallbackPlaylists.set(playlistId, updated);
    await this.persistFallback();
    return { playlist: updated, addedCount: toAdd.length };
  }

  async removeTrackFromPlaylist(
    ownerId: string,
    playlistId: string,
    itemId: string,
  ): Promise<SavedPlaylistDTO> {
    const existing = await this.getOwnedPlaylist(ownerId, playlistId);
    const target = existing.tracks.find((item) => item.id === itemId);
    if (!target) {
      throw new AppError(404, 'NOT_FOUND', 'Track not found in playlist');
    }

    if (this.shouldUsePostgresModel()) {
      try {
        await prisma.savedPlaylistTrack!.delete({ where: { id: itemId } });
        await prisma.savedPlaylist!.update({
          where: { id: playlistId },
          data: { updatedAt: new Date() },
        });
        return await this.getOwnedPlaylist(ownerId, playlistId);
      } catch {
        // Fall through
      }
    }

    await this.ensureFallbackLoaded();
    const nextTracks = existing.tracks
      .filter((item) => item.id !== itemId)
      .map((item, idx) => ({ ...item, position: idx + 1 }));
    const updated: SavedPlaylistDTO = {
      ...existing,
      tracks: nextTracks,
      trackCount: nextTracks.length,
      updatedAt: new Date().toISOString(),
    };
    this.fallbackPlaylists.set(playlistId, updated);
    await this.persistFallback();
    return updated;
  }
}

export const playlistService = new PlaylistService();
