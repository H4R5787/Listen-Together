import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type {
  MusicProviderType,
  PlaylistPlaybackPermission,
  SavedPlaylistDTO,
  SavedPlaylistTrackDTO,
  TrackDTO,
} from '@listen-together/shared';
import { env } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { storagePaths } from '../../config/storage.js';
import {
  isUsingPostgres,
  prisma,
  type AppPrismaClient,
  type SavedPlaylistWithTracks,
} from '../../db/prisma.js';
import { AppError } from '../../utils/errors.js';
import { mediaService } from '../music/media.service.js';

const MAX_PLAYLISTS_PER_USER = 50;
const MAX_TRACKS_PER_PLAYLIST = 100;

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

export interface PlaylistServiceOptions {
  dataDir?: string;
  playlistsFile?: string;
  persistOnTest?: boolean;
}

function normalizePermission(raw: unknown): PlaylistPlaybackPermission {
  return raw === 'HOST_ONLY' ? 'HOST_ONLY' : 'EVERYONE';
}

function normalizeStoredPlaylist(raw: SavedPlaylistDTO): SavedPlaylistDTO {
  const tracks = Array.isArray(raw.tracks)
    ? raw.tracks.map((item, idx) => ({
        ...item,
        position: typeof item.position === 'number' ? item.position : idx + 1,
      }))
    : [];

  return {
    ...raw,
    description: raw.description ?? null,
    playbackPermission: normalizePermission(raw.playbackPermission),
    tracks,
    trackCount: tracks.length,
  };
}

function isMissingSchemaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (code === 'P2021' || code === 'P2022') return true;
  const message = (err as { message?: unknown }).message;
  return (
    typeof message === 'string' &&
    (message.includes('does not exist in the current database') ||
      message.includes('Unknown column') ||
      message.includes('Unknown arg `playbackPermission`'))
  );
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
    playbackPermission: normalizePermission(row.playbackPermission),
    trackCount: tracks.length,
    tracks,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class PlaylistService {
  private readonly dataDir: string;
  private readonly playlistsFile: string;
  private readonly persistOnTest: boolean;
  private readonly fallbackPlaylists = new Map<string, SavedPlaylistDTO>();
  private fallbackLoaded = false;
  private postgresModelUnavailable = false;
  private readonly migratedOwnersToPostgres = new Set<string>();
  private writeQueue: Promise<void> = Promise.resolve();

  constructor(options: PlaylistServiceOptions = {}) {
    this.dataDir = options.dataDir ?? storagePaths.dataDir;
    this.playlistsFile = options.playlistsFile ?? storagePaths.playlistsFile;
    this.persistOnTest = options.persistOnTest ?? false;
  }

  private getCandidateReadFiles(): string[] {
    const candidates = [
      this.playlistsFile,
      path.resolve(process.cwd(), '.data', 'playlists.json'),
      path.resolve(storagePaths.baseDir, 'apps', 'server', '.data', 'playlists.json'),
    ];
    return Array.from(new Set(candidates.map((p) => path.resolve(p))));
  }

  private async ensureFallbackLoaded(): Promise<void> {
    if (this.fallbackLoaded) return;
    this.fallbackLoaded = true;
    if (env.IS_TEST && !this.persistOnTest) return;

    let loadedFromLegacyPath = false;
    for (const filePath of this.getCandidateReadFiles()) {
      try {
        const raw = await readFile(filePath, 'utf8');
        const parsed = JSON.parse(raw) as StoredPlaylistFileData;
        if (Array.isArray(parsed?.playlists)) {
          let addedCount = 0;
          for (const pl of parsed.playlists) {
            if (pl && typeof pl.id === 'string' && typeof pl.ownerId === 'string') {
              if (!this.fallbackPlaylists.has(pl.id)) {
                this.fallbackPlaylists.set(pl.id, normalizeStoredPlaylist(pl));
                addedCount += 1;
              }
            }
          }
          if (addedCount > 0 && filePath !== path.resolve(this.playlistsFile)) {
            loadedFromLegacyPath = true;
          }
        }
      } catch {
        // File does not exist at this path
      }
    }

    if (loadedFromLegacyPath) {
      await this.persistFallback().catch(() => undefined);
    }
  }

  private async persistFallback(): Promise<void> {
    if (env.IS_TEST && !this.persistOnTest) return;
    const snapshot = JSON.stringify({
      playlists: Array.from(this.fallbackPlaylists.values()),
    });

    this.writeQueue = this.writeQueue
      .catch(() => undefined)
      .then(async () => {
        await mkdir(this.dataDir, { recursive: true });
        const tmpPath = path.resolve(this.dataDir, `playlists.${randomUUID()}.tmp`);
        const normalizedDataDir = this.dataDir.endsWith(path.sep)
          ? this.dataDir
          : `${this.dataDir}${path.sep}`;
        if (!tmpPath.startsWith(normalizedDataDir)) {
          throw new Error('Invalid temp playlist path');
        }
        await writeFile(tmpPath, snapshot, 'utf8');
        await rename(tmpPath, this.playlistsFile);
      });

    await this.writeQueue;
  }

  private shouldUsePostgresModel(): boolean {
    return (
      !this.postgresModelUnavailable &&
      isUsingPostgres() &&
      Boolean(prisma.savedPlaylist) &&
      Boolean(prisma.savedPlaylistTrack)
    );
  }

  private handlePostgresSchemaError(operation: string, err: unknown): never | void {
    if (err instanceof AppError) {
      throw err;
    }
    if (isMissingSchemaError(err)) {
      this.postgresModelUnavailable = true;
      logger.warn(
        { operation, reason: err instanceof Error ? err.message : String(err) },
        'PostgreSQL SavedPlaylist schema missing or behind; using disk playlist storage',
      );
      return;
    }
    logger.error({ operation, err }, 'PostgreSQL playlist operation failed');
    throw err;
  }

  private async ensureOwnerRecordInTx(tx: AppPrismaClient, ownerId: string): Promise<void> {
    const existing = await tx.user.findUnique({ where: { id: ownerId } });
    if (existing) return;
    try {
      await tx.user.create({
        data: {
          id: ownerId,
          displayName: 'Listener',
          avatarUrl: null,
          isGuest: false,
        },
      });
    } catch {
      // Ignore concurrent user insert
    }
  }

  private async syncFallbackOwnerPlaylistsToPostgres(ownerId: string): Promise<void> {
    if (!this.shouldUsePostgresModel() || this.migratedOwnersToPostgres.has(ownerId)) {
      return;
    }
    this.migratedOwnersToPostgres.add(ownerId);

    await this.ensureFallbackLoaded();
    const pendingForOwner = Array.from(this.fallbackPlaylists.values()).filter(
      (p) => p.ownerId === ownerId,
    );
    if (pendingForOwner.length === 0) return;

    try {
      const existingRows = await prisma.savedPlaylist!.findMany({
        where: { ownerId },
        include: { tracks: { include: { track: true }, orderBy: { position: 'asc' } } },
        orderBy: { updatedAt: 'desc' },
      });
      const existingIds = new Set(existingRows.map((r) => r.id));

      for (const pl of pendingForOwner) {
        if (existingIds.has(pl.id)) continue;

        await prisma.$transaction(async (tx) => {
          await this.ensureOwnerRecordInTx(tx, ownerId);
          await tx.savedPlaylist!.create({
            data: {
              id: pl.id,
              ownerId: pl.ownerId,
              name: pl.name,
              description: pl.description,
              playbackPermission: normalizePermission(pl.playbackPermission),
            },
          });

          const seenKeys = new Set<string>();
          let pos = 1;
          for (const item of pl.tracks) {
            const key = `${item.track.provider}:${item.track.providerTrackId}`;
            if (seenKeys.has(key)) continue;
            seenKeys.add(key);

            const track = await tx.track.upsert({
              where: {
                provider_providerTrackId: {
                  provider: item.track.provider,
                  providerTrackId: item.track.providerTrackId,
                },
              },
              create: {
                provider: item.track.provider,
                providerTrackId: item.track.providerTrackId,
                title: item.track.title,
                artist: item.track.artist,
                artworkUrl: item.track.artworkUrl ?? null,
                durationMs: item.track.durationMs ?? null,
                isEmbeddable: item.track.isEmbeddable ?? true,
              },
              update: {},
            });

            await tx.savedPlaylistTrack!.create({
              data: {
                playlistId: pl.id,
                trackId: track.id,
                position: pos,
              },
            });
            pos += 1;
          }
        });
      }
    } catch (err) {
      this.migratedOwnersToPostgres.delete(ownerId);
      if (isMissingSchemaError(err)) {
        this.handlePostgresSchemaError('syncFallbackOwnerPlaylistsToPostgres', err);
      } else {
        logger.warn({ ownerId, err }, 'Deferred migrating fallback playlists into PostgreSQL');
      }
    }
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
    this.migratedOwnersToPostgres.clear();
    this.postgresModelUnavailable = false;
    this.fallbackLoaded = false;
  }

  async listUserPlaylists(ownerId: string): Promise<SavedPlaylistDTO[]> {
    if (this.shouldUsePostgresModel()) {
      await this.syncFallbackOwnerPlaylistsToPostgres(ownerId);
    }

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
      } catch (err) {
        this.handlePostgresSchemaError('listUserPlaylists', err);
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
        this.handlePostgresSchemaError('getOwnedPlaylist', err);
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
    return normalizeStoredPlaylist(playlist);
  }

  async createPlaylist(
    ownerId: string,
    input: {
      name: string;
      description?: string | null;
      playbackPermission?: PlaylistPlaybackPermission;
      tracks?: PlaylistTrackInput[];
    },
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
    const permission = normalizePermission(input.playbackPermission);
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
        const createdId = await prisma.$transaction(async (tx) => {
          await this.ensureOwnerRecordInTx(tx, ownerId);
          const created = await tx.savedPlaylist!.create({
            data: {
              ownerId,
              name: cleanName,
              description: cleanDescription,
              playbackPermission: permission,
            },
          });

          for (let i = 0; i < uniqueInputs.length; i += 1) {
            const item = uniqueInputs[i]!;
            const track = await tx.track.upsert({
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
            await tx.savedPlaylistTrack!.create({
              data: {
                playlistId: created.id,
                trackId: track.id,
                position: i + 1,
              },
            });
          }

          return created.id;
        });

        return await this.getOwnedPlaylist(ownerId, createdId);
      } catch (err) {
        this.handlePostgresSchemaError('createPlaylist', err);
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
      playbackPermission: permission,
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
    input: {
      name?: string;
      description?: string | null;
      playbackPermission?: PlaylistPlaybackPermission;
    },
  ): Promise<SavedPlaylistDTO> {
    const existing = await this.getOwnedPlaylist(ownerId, playlistId);
    const nextName = input.name !== undefined ? input.name.trim() : existing.name;
    const nextDescription =
      input.description !== undefined
        ? input.description?.trim()
          ? input.description.trim()
          : null
        : existing.description;
    const nextPermission =
      input.playbackPermission !== undefined
        ? normalizePermission(input.playbackPermission)
        : existing.playbackPermission;

    if (this.shouldUsePostgresModel()) {
      try {
        await prisma.savedPlaylist!.update({
          where: { id: playlistId },
          data: {
            name: nextName,
            description: nextDescription,
            playbackPermission: nextPermission,
            updatedAt: new Date(),
          },
        });
        return await this.getOwnedPlaylist(ownerId, playlistId);
      } catch (err) {
        this.handlePostgresSchemaError('updatePlaylist', err);
      }
    }

    await this.ensureFallbackLoaded();
    const updated: SavedPlaylistDTO = {
      ...existing,
      name: nextName,
      description: nextDescription,
      playbackPermission: nextPermission,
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
        await this.ensureFallbackLoaded();
        if (this.fallbackPlaylists.delete(playlistId)) {
          await this.persistFallback();
        }
        return { deleted: true };
      } catch (err) {
        this.handlePostgresSchemaError('deletePlaylist', err);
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
        await prisma.$transaction(async (tx) => {
          let nextPos =
            existing.tracks.reduce((max, item) => Math.max(max, item.position), 0) + 1;
          for (const item of toAdd) {
            const track = await tx.track.upsert({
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
            await tx.savedPlaylistTrack!.create({
              data: {
                playlistId,
                trackId: track.id,
                position: nextPos,
              },
            });
            nextPos += 1;
          }
          await tx.savedPlaylist!.update({
            where: { id: playlistId },
            data: { updatedAt: new Date() },
          });
        });
        const refreshed = await this.getOwnedPlaylist(ownerId, playlistId);
        return { playlist: refreshed, addedCount: toAdd.length };
      } catch (err) {
        this.handlePostgresSchemaError('addTracksToPlaylist', err);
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
        await prisma.$transaction(async (tx) => {
          await tx.savedPlaylistTrack!.delete({ where: { id: itemId } });
          await tx.savedPlaylist!.update({
            where: { id: playlistId },
            data: { updatedAt: new Date() },
          });
        });
        return await this.getOwnedPlaylist(ownerId, playlistId);
      } catch (err) {
        this.handlePostgresSchemaError('removeTrackFromPlaylist', err);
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
