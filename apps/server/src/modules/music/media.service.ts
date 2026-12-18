import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { UPLOAD_TRACK_ID_REGEX, type MusicSearchResult } from '@listen-together/shared';
import { env } from '../../config/env.js';
import { storagePaths } from '../../config/storage.js';
import { AppError } from '../../utils/errors.js';

export const MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // 500 MB
const STREAM_URL_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const UPLOAD_DIR = storagePaths.uploadDir;
const DATA_DIR = storagePaths.dataDir;
const ACCOUNT_MEDIA_FILE = storagePaths.accountMediaFile;

export type MediaExtension = 'mp3' | 'mp4' | 'm4a' | 'wav' | 'ogg' | 'webm';
export type MediaKind = 'audio' | 'video';

export interface UploadedMediaRecord {
  fileId: string;
  roomId: string | null;
  ownerId: string | null;
  linkedRoomIds: string[];
  uploadedById: string;
  uploadedByName: string;
  ext: MediaExtension;
  mimeType: string;
  kind: MediaKind;
  title: string;
  sizeBytes: number;
  durationMs: number | null;
  createdAt: Date;
}

interface SerializedMediaRecord {
  fileId: string;
  roomId: string | null;
  ownerId: string;
  linkedRoomIds: string[];
  uploadedById: string;
  uploadedByName: string;
  ext: MediaExtension;
  mimeType: string;
  kind: MediaKind;
  title: string;
  sizeBytes: number;
  durationMs: number | null;
  createdAt: string;
}

const EXTENSION_META: Record<MediaExtension, { mimeType: string; kind: MediaKind }> = {
  mp3: { mimeType: 'audio/mpeg', kind: 'audio' },
  mp4: { mimeType: 'video/mp4', kind: 'video' },
  m4a: { mimeType: 'audio/mp4', kind: 'audio' },
  wav: { mimeType: 'audio/wav', kind: 'audio' },
  ogg: { mimeType: 'audio/ogg', kind: 'audio' },
  webm: { mimeType: 'video/webm', kind: 'video' },
};

function matchesMp3Signature(buf: Buffer): boolean {
  if (buf.length < 3) return false;
  // ID3v2 header
  if (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    return true;
  }
  // Raw MPEG frame sync (11 set bits: 0xFF followed by >= 0xE0)
  for (let i = 0; i < Math.min(buf.length - 1, 512); i += 1) {
    if (buf[i] === 0xff && (buf[i + 1]! & 0xe0) === 0xe0) {
      return true;
    }
  }
  return false;
}

function matchesMp4Signature(buf: Buffer): boolean {
  // ISO Base Media File Format: box size (4 bytes) + 'ftyp' at bytes 4..7
  return buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp';
}

function matchesWavSignature(buf: Buffer): boolean {
  return (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  );
}

function matchesOggSignature(buf: Buffer): boolean {
  return buf.length >= 4 && buf.subarray(0, 4).toString('ascii') === 'OggS';
}

function matchesWebmSignature(buf: Buffer): boolean {
  return (
    buf.length >= 4 &&
    buf[0] === 0x1a &&
    buf[1] === 0x45 &&
    buf[2] === 0xdf &&
    buf[3] === 0xa3
  );
}

function detectExtension(rawFilename: string, contentTypeHeader: string, buf: Buffer): MediaExtension {
  const lowerName = rawFilename.toLowerCase();
  const mime = contentTypeHeader.split(';')[0]?.trim().toLowerCase() ?? '';

  const extMatch = /\.([a-z0-9]{2,5})$/i.exec(lowerName);
  const claimedExt = extMatch?.[1]?.toLowerCase();

  let candidate: MediaExtension | null = null;
  if (claimedExt && claimedExt in EXTENSION_META) {
    candidate = claimedExt as MediaExtension;
  } else if (mime === 'audio/mpeg' || mime === 'audio/mp3') {
    candidate = 'mp3';
  } else if (mime === 'video/mp4') {
    candidate = 'mp4';
  } else if (mime === 'audio/mp4' || mime === 'audio/x-m4a') {
    candidate = 'm4a';
  } else if (mime === 'audio/wav' || mime === 'audio/x-wav') {
    candidate = 'wav';
  } else if (mime === 'audio/ogg' || mime === 'application/ogg') {
    candidate = 'ogg';
  } else if (mime === 'video/webm' || mime === 'audio/webm') {
    candidate = 'webm';
  }

  if (!candidate) {
    throw new AppError(
      400,
      'INVALID_INPUT',
      'Unsupported file type. Please upload an MP3, MP4, M4A, WAV, OGG, or WebM file.',
    );
  }

  const signatureOk =
    (candidate === 'mp3' && matchesMp3Signature(buf)) ||
    ((candidate === 'mp4' || candidate === 'm4a') && matchesMp4Signature(buf)) ||
    (candidate === 'wav' && matchesWavSignature(buf)) ||
    (candidate === 'ogg' && matchesOggSignature(buf)) ||
    (candidate === 'webm' && matchesWebmSignature(buf));

  if (!signatureOk) {
    throw new AppError(
      400,
      'INVALID_INPUT',
      `The uploaded file content does not match a valid ${candidate.toUpperCase()} media file.`,
    );
  }

  return candidate;
}

function sanitizeTitleFromFilename(rawFilename: string, ext: MediaExtension): string {
  const baseName = path.basename(rawFilename).replace(/\.[a-z0-9]{2,5}$/i, '');
  const cleaned = baseName.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length > 0) {
    return cleaned.slice(0, 180);
  }
  return `Uploaded ${ext.toUpperCase()}`;
}

export class MediaService {
  private readonly registry = new Map<string, UploadedMediaRecord>();
  private accountMediaLoaded = false;
  private writeQueue: Promise<void> = Promise.resolve();

  private getCandidateAccountMediaFiles(): string[] {
    const candidates = [
      ACCOUNT_MEDIA_FILE,
      path.resolve(process.cwd(), '.data', 'account-media.json'),
      path.resolve(storagePaths.baseDir, 'apps', 'server', '.data', 'account-media.json'),
    ];
    return Array.from(new Set(candidates.map((p) => path.resolve(p))));
  }

  private getCandidateUploadDirs(): string[] {
    const candidates = [
      UPLOAD_DIR,
      path.resolve(process.cwd(), 'uploads'),
      path.resolve(storagePaths.baseDir, 'apps', 'server', 'uploads'),
    ];
    return Array.from(new Set(candidates.map((p) => path.resolve(p))));
  }

  private resolveExistingMediaPath(fileId: string): string | null {
    if (!UPLOAD_TRACK_ID_REGEX.test(fileId)) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid media file identifier');
    }
    for (const dir of this.getCandidateUploadDirs()) {
      const normalizedDir = dir.endsWith(path.sep) ? dir : `${dir}${path.sep}`;
      const resolved = path.resolve(dir, fileId);
      if (resolved.startsWith(normalizedDir) && fs.existsSync(resolved)) {
        return resolved;
      }
    }
    return null;
  }

  private resolveSafePath(fileId: string): string {
    if (!UPLOAD_TRACK_ID_REGEX.test(fileId)) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid media file identifier');
    }
    const normalizedDir = UPLOAD_DIR.endsWith(path.sep) ? UPLOAD_DIR : `${UPLOAD_DIR}${path.sep}`;
    const resolved = path.resolve(UPLOAD_DIR, fileId);
    if (!resolved.startsWith(normalizedDir)) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid media file path');
    }
    return resolved;
  }

  private async ensureAccountMediaLoaded(): Promise<void> {
    if (this.accountMediaLoaded) return;
    this.accountMediaLoaded = true;
    if (env.IS_TEST) return;

    let loadedFromLegacyPath = false;
    for (const mediaFile of this.getCandidateAccountMediaFiles()) {
      try {
        const raw = await readFile(mediaFile, 'utf8');
        const parsed = JSON.parse(raw) as { media?: SerializedMediaRecord[] };
        if (!Array.isArray(parsed?.media)) continue;

        let addedCount = 0;
        for (const item of parsed.media) {
          if (
            !item ||
            typeof item.fileId !== 'string' ||
            typeof item.ownerId !== 'string' ||
            !UPLOAD_TRACK_ID_REGEX.test(item.fileId) ||
            !(item.ext in EXTENSION_META)
          ) {
            continue;
          }
          const existingPath = this.resolveExistingMediaPath(item.fileId);
          if (!existingPath) continue;

          if (!this.registry.has(item.fileId)) {
            this.registry.set(item.fileId, {
              fileId: item.fileId,
              roomId: item.roomId ?? null,
              ownerId: item.ownerId,
              linkedRoomIds: Array.isArray(item.linkedRoomIds) ? item.linkedRoomIds : [],
              uploadedById: item.uploadedById,
              uploadedByName: item.uploadedByName,
              ext: item.ext,
              mimeType: item.mimeType,
              kind: item.kind,
              title: item.title,
              sizeBytes: item.sizeBytes,
              durationMs: item.durationMs ?? null,
              createdAt: new Date(item.createdAt),
            });
            addedCount += 1;
          }
        }

        if (addedCount > 0 && mediaFile !== path.resolve(ACCOUNT_MEDIA_FILE)) {
          loadedFromLegacyPath = true;
        }
      } catch {
        // No saved account media index at this path
      }
    }

    if (loadedFromLegacyPath) {
      await this.persistAccountMedia().catch(() => undefined);
    }
  }

  private async persistAccountMedia(): Promise<void> {
    if (env.IS_TEST) return;

    const serializable: SerializedMediaRecord[] = [];
    for (const rec of this.registry.values()) {
      if (!rec.ownerId) continue;
      serializable.push({
        fileId: rec.fileId,
        roomId: rec.roomId,
        ownerId: rec.ownerId,
        linkedRoomIds: rec.linkedRoomIds,
        uploadedById: rec.uploadedById,
        uploadedByName: rec.uploadedByName,
        ext: rec.ext,
        mimeType: rec.mimeType,
        kind: rec.kind,
        title: rec.title,
        sizeBytes: rec.sizeBytes,
        durationMs: rec.durationMs,
        createdAt: rec.createdAt.toISOString(),
      });
    }

    const payload = JSON.stringify({ media: serializable });
    const normalizedDataDir = DATA_DIR.endsWith(path.sep) ? DATA_DIR : `${DATA_DIR}${path.sep}`;
    this.writeQueue = this.writeQueue
      .catch(() => undefined)
      .then(async () => {
        await mkdir(DATA_DIR, { recursive: true });
        const tmpPath = path.resolve(DATA_DIR, `account-media.${randomUUID()}.tmp`);
        if (!tmpPath.startsWith(normalizedDataDir)) {
          throw new Error('Invalid temp account media path');
        }
        await writeFile(tmpPath, payload, 'utf8');
        await rename(tmpPath, ACCOUNT_MEDIA_FILE);
      });

    await this.writeQueue;
  }

  clearMemoryForTest(): void {
    this.registry.clear();
    this.accountMediaLoaded = true;
  }

  private registerMediaRecord(params: {
    fileId: string;
    roomId: string | null;
    ownerId?: string | null;
    uploadedById: string;
    uploadedByName: string;
    ext: MediaExtension;
    originalFilename: string;
    sizeBytes: number;
    durationMs?: number | null;
  }): { track: MusicSearchResult; record: UploadedMediaRecord } {
    const meta = EXTENSION_META[params.ext];
    const title = sanitizeTitleFromFilename(params.originalFilename, params.ext);
    const safeDuration =
      typeof params.durationMs === 'number' &&
      Number.isFinite(params.durationMs) &&
      params.durationMs >= 0 &&
      params.durationMs <= 86_400_000
        ? Math.round(params.durationMs)
        : null;

    const record: UploadedMediaRecord = {
      fileId: params.fileId,
      roomId: params.roomId,
      ownerId: params.ownerId ?? null,
      linkedRoomIds: [],
      uploadedById: params.uploadedById,
      uploadedByName: params.uploadedByName,
      ext: params.ext,
      mimeType: meta.mimeType,
      kind: meta.kind,
      title,
      sizeBytes: params.sizeBytes,
      durationMs: safeDuration,
      createdAt: new Date(),
    };

    this.registry.set(params.fileId, record);

    const track: MusicSearchResult = {
      provider: 'UPLOAD',
      providerTrackId: params.fileId,
      title,
      artist: `Uploaded by ${params.uploadedByName} (${params.ext.toUpperCase()})`,
      artworkUrl: null,
      durationMs: safeDuration,
      isEmbeddable: true,
    };

    return { track, record };
  }

  async saveUploadedMedia(params: {
    roomId: string | null;
    ownerId?: string | null;
    uploadedById: string;
    uploadedByName: string;
    originalFilename: string;
    contentType: string;
    buffer: Buffer;
    durationMs?: number | null;
  }): Promise<{ track: MusicSearchResult; record: UploadedMediaRecord }> {
    await this.ensureAccountMediaLoaded();

    if (!Buffer.isBuffer(params.buffer) || params.buffer.length === 0) {
      throw new AppError(400, 'INVALID_INPUT', 'Uploaded file is empty');
    }
    if (params.buffer.length > MAX_UPLOAD_BYTES) {
      throw new AppError(413, 'INVALID_INPUT', 'Uploaded file exceeds the 500 MB size limit');
    }

    const ext = detectExtension(params.originalFilename, params.contentType, params.buffer);
    const fileId = `${randomUUID()}.${ext}`;
    const safePath = this.resolveSafePath(fileId);

    await fs.promises.mkdir(UPLOAD_DIR, { recursive: true });
    await fs.promises.writeFile(safePath, params.buffer);

    const created = this.registerMediaRecord({
      fileId,
      roomId: params.roomId,
      ownerId: params.ownerId ?? null,
      uploadedById: params.uploadedById,
      uploadedByName: params.uploadedByName,
      ext,
      originalFilename: params.originalFilename,
      sizeBytes: params.buffer.length,
      durationMs: params.durationMs,
    });

    if (created.record.ownerId) {
      await this.persistAccountMedia();
    }

    return created;
  }

  async saveUploadedMediaStream(params: {
    roomId: string | null;
    ownerId?: string | null;
    uploadedById: string;
    uploadedByName: string;
    originalFilename: string;
    contentType: string;
    stream: Readable;
    durationMs?: number | null;
  }): Promise<{ track: MusicSearchResult; record: UploadedMediaRecord }> {
    await this.ensureAccountMediaLoaded();
    await fs.promises.mkdir(UPLOAD_DIR, { recursive: true });
    const tempPath = path.resolve(UPLOAD_DIR, `.tmp-${randomUUID()}`);
    if (!tempPath.startsWith(UPLOAD_DIR + path.sep)) {
      throw new AppError(400, 'INVALID_INPUT', 'Invalid upload path');
    }

    const headerChunks: Buffer[] = [];
    let headerBytes = 0;
    let totalBytes = 0;

    try {
      await new Promise<void>((resolve, reject) => {
        const writeStream = fs.createWriteStream(tempPath);
        let finished = false;

        const fail = (err: Error) => {
          if (finished) return;
          finished = true;
          params.stream.unpipe(writeStream);
          writeStream.destroy();
          reject(err);
        };

        params.stream.on('data', (chunk: Buffer | string) => {
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > MAX_UPLOAD_BYTES) {
            fail(new AppError(413, 'INVALID_INPUT', 'Uploaded file exceeds the 500 MB size limit'));
            return;
          }
          if (headerBytes < 512) {
            const slice = buf.subarray(0, 512 - headerBytes);
            headerChunks.push(slice);
            headerBytes += slice.length;
          }
        });

        params.stream.on('aborted', () => {
          fail(new AppError(400, 'INVALID_INPUT', 'Upload stream was aborted'));
        });
        params.stream.on('error', (err) => fail(err));
        writeStream.on('error', (err) => fail(err));
        writeStream.on('finish', () => {
          if (!finished) {
            finished = true;
            resolve();
          }
        });

        params.stream.pipe(writeStream);
      });

      if (totalBytes === 0) {
        throw new AppError(400, 'INVALID_INPUT', 'Uploaded file is empty');
      }

      const headerBuf = Buffer.concat(headerChunks);
      const ext = detectExtension(params.originalFilename, params.contentType, headerBuf);
      const fileId = `${randomUUID()}.${ext}`;
      const safePath = this.resolveSafePath(fileId);

      await fs.promises.rename(tempPath, safePath);

      const created = this.registerMediaRecord({
        fileId,
        roomId: params.roomId,
        ownerId: params.ownerId ?? null,
        uploadedById: params.uploadedById,
        uploadedByName: params.uploadedByName,
        ext,
        originalFilename: params.originalFilename,
        sizeBytes: totalBytes,
        durationMs: params.durationMs,
      });

      if (created.record.ownerId) {
        await this.persistAccountMedia();
      }

      return created;
    } catch (err) {
      await fs.promises.unlink(tempPath).catch(() => undefined);
      throw err;
    }
  }

  async retainMediaForAccount(fileId: string, ownerId: string): Promise<UploadedMediaRecord> {
    await this.ensureAccountMediaLoaded();
    const existingPath = this.resolveExistingMediaPath(fileId);
    const record = this.registry.get(fileId);
    if (!record || !existingPath) {
      throw new AppError(404, 'NOT_FOUND', 'Uploaded media file is no longer available');
    }
    if (record.ownerId && record.ownerId !== ownerId) {
      throw new AppError(403, 'FORBIDDEN', 'You do not own this uploaded media file');
    }
    if (!record.ownerId) {
      record.ownerId = ownerId;
      await this.persistAccountMedia();
    }
    return record;
  }

  async assertCanAddMediaToRoom(
    roomId: string,
    userId: string,
    fileId: string,
  ): Promise<UploadedMediaRecord> {
    await this.ensureAccountMediaLoaded();
    const existingPath = this.resolveExistingMediaPath(fileId);
    const record = this.registry.get(fileId);
    if (!record || !existingPath) {
      throw new AppError(404, 'NOT_FOUND', 'Uploaded media file not found for this room');
    }

    const allowed =
      record.roomId === roomId ||
      record.ownerId === userId ||
      record.linkedRoomIds.includes(roomId);

    if (!allowed) {
      throw new AppError(404, 'NOT_FOUND', 'Uploaded media file not found for this room');
    }

    if (record.roomId !== roomId && !record.linkedRoomIds.includes(roomId)) {
      record.linkedRoomIds.push(roomId);
      if (record.ownerId) {
        await this.persistAccountMedia();
      }
    }

    return record;
  }

  async assertMediaBelongsToRoom(roomId: string, fileId: string): Promise<UploadedMediaRecord> {
    await this.ensureAccountMediaLoaded();
    const record = this.registry.get(fileId);
    const accessible =
      record && (record.roomId === roomId || record.linkedRoomIds.includes(roomId));
    if (!accessible) {
      throw new AppError(404, 'NOT_FOUND', 'Uploaded media file not found for this room');
    }
    return record;
  }

  async createSignedStreamUrl(
    roomId: string,
    fileId: string,
  ): Promise<{
    streamUrl: string;
    kind: MediaKind;
    mimeType: string;
  }> {
    const record = await this.assertMediaBelongsToRoom(roomId, fileId);
    const exp = Date.now() + STREAM_URL_TTL_MS;
    const sig = this.computeSignature(roomId, fileId, exp);
    return {
      streamUrl: `/api/music/stream/${encodeURIComponent(roomId)}/${encodeURIComponent(fileId)}?exp=${exp}&sig=${sig}`,
      kind: record.kind,
      mimeType: record.mimeType,
    };
  }

  verifyStreamSignature(roomId: string, fileId: string, expRaw: string, sigRaw: string): boolean {
    const exp = Number(expRaw);
    if (!Number.isFinite(exp) || Date.now() > exp) {
      return false;
    }
    const expected = this.computeSignature(roomId, fileId, exp);
    const a = Buffer.from(sigRaw, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }

  async getReadableMediaFile(
    roomId: string,
    fileId: string,
  ): Promise<{ filePath: string; sizeBytes: number; record: UploadedMediaRecord }> {
    const record = await this.assertMediaBelongsToRoom(roomId, fileId);
    const filePath = this.resolveExistingMediaPath(fileId) ?? this.resolveSafePath(fileId);
    try {
      const stat = await fs.promises.stat(filePath);
      return { filePath, sizeBytes: stat.size, record };
    } catch {
      throw new AppError(404, 'NOT_FOUND', 'Uploaded media file is no longer available');
    }
  }

  async cleanupRoomMedia(roomId: string): Promise<void> {
    await this.ensureAccountMediaLoaded();
    let mutatedAccountMetadata = false;

    for (const entry of this.registry.values()) {
      if (entry.linkedRoomIds.includes(roomId)) {
        entry.linkedRoomIds = entry.linkedRoomIds.filter((id) => id !== roomId);
        if (entry.ownerId) {
          mutatedAccountMetadata = true;
        }
      }
    }

    const entries = Array.from(this.registry.values()).filter(
      (r) => r.roomId === roomId && !r.ownerId,
    );
    await Promise.all(
      entries.map(async (entry) => {
        this.registry.delete(entry.fileId);
        try {
          const safePath = this.resolveSafePath(entry.fileId);
          await fs.promises.unlink(safePath);
        } catch {
          // Ignore missing files on cleanup
        }
      }),
    );

    if (mutatedAccountMetadata) {
      await this.persistAccountMedia();
    }
  }

  listMediaRecords(): UploadedMediaRecord[] {
    return Array.from(this.registry.values());
  }

  getUsageStats(): {
    totalFiles: number;
    totalBytes: number;
    audioFiles: number;
    videoFiles: number;
  } {
    let totalBytes = 0;
    let audioFiles = 0;
    let videoFiles = 0;
    for (const rec of this.registry.values()) {
      totalBytes += rec.sizeBytes;
      if (rec.kind === 'video') {
        videoFiles += 1;
      } else {
        audioFiles += 1;
      }
    }
    return {
      totalFiles: this.registry.size,
      totalBytes,
      audioFiles,
      videoFiles,
    };
  }

  private computeSignature(roomId: string, fileId: string, exp: number): string {
    return createHmac('sha256', env.SESSION_SECRET)
      .update(`media:${roomId}:${fileId}:${exp}`)
      .digest('hex');
  }
}

export const mediaService = new MediaService();
