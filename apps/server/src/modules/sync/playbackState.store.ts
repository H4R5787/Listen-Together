import { randomUUID } from 'node:crypto';
import type { PlaybackStateDTO } from '@listen-together/shared';
import type { Redis } from 'ioredis';

export interface StoredPlaybackRecord {
  state: PlaybackStateDTO;
  lastTurnUserId: string | null;
}

export interface PlaybackStateStore {
  getPlayback(roomId: string): Promise<StoredPlaybackRecord | null>;
  setPlayback(roomId: string, record: StoredPlaybackRecord): Promise<void>;
  deleteRoomState(roomId: string): Promise<void>;
  addVoteSkip(roomId: string, trackId: string, stateVersion: number, userId: string): Promise<string[]>;
  getVoteSkipVoters(roomId: string, trackId: string, stateVersion: number): Promise<string[]>;
  clearVoteSkip(roomId: string): Promise<void>;
  withRoomLock<T>(roomId: string, fn: () => Promise<T>): Promise<T>;
}

const RELEASE_LOCK_LUA = `
if redis.call("get", KEYS[1]) == ARGV[1] then
  return redis.call("del", KEYS[1])
else
  return 0
end
`;

export class RedisPlaybackStateStore implements PlaybackStateStore {
  constructor(private readonly redis: Redis) {}

  private playbackKey(roomId: string): string {
    return `lt:room:${roomId}:playback`;
  }

  private voteKey(roomId: string): string {
    return `lt:room:${roomId}:votes`;
  }

  private lockKey(roomId: string): string {
    return `lt:room:${roomId}:lock`;
  }

  async getPlayback(roomId: string): Promise<StoredPlaybackRecord | null> {
    const raw = await this.redis.get(this.playbackKey(roomId));
    if (!raw) return null;
    return JSON.parse(raw) as StoredPlaybackRecord;
  }

  async setPlayback(roomId: string, record: StoredPlaybackRecord): Promise<void> {
    await this.redis.set(
      this.playbackKey(roomId),
      JSON.stringify(record),
      'EX',
      60 * 60 * 24,
    );
  }

  async deleteRoomState(roomId: string): Promise<void> {
    await this.redis.del(this.playbackKey(roomId), this.voteKey(roomId));
  }

  async addVoteSkip(
    roomId: string,
    trackId: string,
    stateVersion: number,
    userId: string,
  ): Promise<string[]> {
    const key = this.voteKey(roomId);
    const metaKey = `${key}:meta`;
    const expectedMeta = `${trackId}:${stateVersion}`;
    const currentMeta = await this.redis.get(metaKey);

    if (currentMeta !== expectedMeta) {
      await this.redis.del(key);
      await this.redis.set(metaKey, expectedMeta, 'EX', 60 * 60 * 6);
    }

    await this.redis.sadd(key, userId);
    await this.redis.expire(key, 60 * 60 * 6);
    return this.redis.smembers(key);
  }

  async getVoteSkipVoters(
    roomId: string,
    trackId: string,
    stateVersion: number,
  ): Promise<string[]> {
    const key = this.voteKey(roomId);
    const metaKey = `${key}:meta`;
    const currentMeta = await this.redis.get(metaKey);
    if (currentMeta !== `${trackId}:${stateVersion}`) {
      return [];
    }
    return this.redis.smembers(key);
  }

  async clearVoteSkip(roomId: string): Promise<void> {
    const key = this.voteKey(roomId);
    await this.redis.del(key, `${key}:meta`);
  }

  async withRoomLock<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
    const key = this.lockKey(roomId);
    const token = randomUUID();
    const ttlMs = 5000;
    const maxAttempts = 30;

    let acquired = false;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const res = await this.redis.set(key, token, 'PX', ttlMs, 'NX');
      if (res === 'OK') {
        acquired = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 25));
    }

    if (!acquired) {
      throw new Error(`Timed out acquiring room lock for ${roomId}`);
    }

    try {
      return await fn();
    } finally {
      await this.redis.eval(RELEASE_LOCK_LUA, 1, key, token).catch(() => undefined);
    }
  }
}

export class InMemoryPlaybackStateStore implements PlaybackStateStore {
  private readonly playbacks = new Map<string, StoredPlaybackRecord>();
  private readonly votes = new Map<string, { meta: string; voters: Set<string> }>();
  private readonly chains = new Map<string, Promise<unknown>>();

  async getPlayback(roomId: string): Promise<StoredPlaybackRecord | null> {
    return this.playbacks.get(roomId) ?? null;
  }

  async setPlayback(roomId: string, record: StoredPlaybackRecord): Promise<void> {
    this.playbacks.set(roomId, record);
  }

  async deleteRoomState(roomId: string): Promise<void> {
    this.playbacks.delete(roomId);
    this.votes.delete(roomId);
  }

  async addVoteSkip(
    roomId: string,
    trackId: string,
    stateVersion: number,
    userId: string,
  ): Promise<string[]> {
    const meta = `${trackId}:${stateVersion}`;
    const existing = this.votes.get(roomId);
    if (!existing || existing.meta !== meta) {
      const voters = new Set<string>([userId]);
      this.votes.set(roomId, { meta, voters });
      return Array.from(voters);
    }
    existing.voters.add(userId);
    return Array.from(existing.voters);
  }

  async getVoteSkipVoters(
    roomId: string,
    trackId: string,
    stateVersion: number,
  ): Promise<string[]> {
    const existing = this.votes.get(roomId);
    if (!existing || existing.meta !== `${trackId}:${stateVersion}`) {
      return [];
    }
    return Array.from(existing.voters);
  }

  async clearVoteSkip(roomId: string): Promise<void> {
    this.votes.delete(roomId);
  }

  async withRoomLock<T>(roomId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(roomId) ?? Promise.resolve();
    let release!: () => void;
    const next = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.chains.set(roomId, prev.then(() => next));
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}
