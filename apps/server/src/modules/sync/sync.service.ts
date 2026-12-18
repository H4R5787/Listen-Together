import {
  applyPauseTransition,
  applyPlayTransition,
  applySeekTransition,
  canControlPlayback,
  canSkipDirectly,
  canVoteSkip,
  computeExpectedPositionMs,
  computeVoteSkipState,
  type MusicProviderType,
  type PlaybackStateDTO,
  type QueueItemDTO,
  type QueueMode,
  type RoomSnapshotDTO,
  type TrackDTO,
  type VoteSkipStateDTO,
} from '@listen-together/shared';
import { prisma } from '../../db/prisma.js';
import { AppError } from '../../utils/errors.js';
import { queueService } from '../queue/queue.service.js';
import { roomRepository } from '../rooms/room.repository.js';
import { roomService } from '../rooms/room.service.js';
import {
  InMemoryPlaybackStateStore,
  type PlaybackStateStore,
  type StoredPlaybackRecord,
} from './playbackState.store.js';
import { trackTimerService } from './trackTimer.service.js';

export interface TrackAdvanceResult {
  previousTrackId: string | null;
  currentTrack: TrackDTO | null;
  playback: PlaybackStateDTO;
  queue: QueueItemDTO[];
  playedTracks: QueueItemDTO[];
  voteSkip: VoteSkipStateDTO;
}

export class SyncService {
  private store: PlaybackStateStore = new InMemoryPlaybackStateStore();

  setStore(store: PlaybackStateStore): void {
    this.store = store;
  }

  private async loadOrCreateRecord(roomId: string): Promise<StoredPlaybackRecord> {
    const cached = await this.store.getPlayback(roomId);
    if (cached) {
      return {
        ...cached,
        state: { ...cached.state, serverNow: Date.now() },
      };
    }

    const fromDb = await roomRepository.getPlaybackState(roomId);
    if (fromDb) {
      await this.store.setPlayback(roomId, fromDb);
      return fromDb;
    }

    const now = Date.now();
    const initial: StoredPlaybackRecord = {
      state: {
        roomId,
        currentTrackId: null,
        currentTrack: null,
        isPlaying: false,
        positionMs: 0,
        startedAtServerTime: now,
        durationMs: null,
        stateVersion: 1,
        updatedAt: now,
        serverNow: now,
      },
      lastTurnUserId: null,
    };

    await this.store.setPlayback(roomId, initial);
    return initial;
  }

  private async saveRecord(record: StoredPlaybackRecord): Promise<void> {
    await this.store.setPlayback(record.state.roomId, record);
    await roomRepository.savePlaybackState(record.state, record.lastTurnUserId);
    trackTimerService.scheduleForState(record.state);
  }

  private assertNotStale(currentVersion: number, expectedVersion?: number): void {
    if (expectedVersion !== undefined && expectedVersion < currentVersion) {
      throw new AppError(
        409,
        'STALE_STATE',
        `Playback state has moved ahead (expected v${expectedVersion}, current v${currentVersion})`,
      );
    }
  }

  async getPlaybackState(roomId: string): Promise<PlaybackStateDTO> {
    const record = await this.loadOrCreateRecord(roomId);
    return { ...record.state, serverNow: Date.now() };
  }

  async getVoteSkipState(roomId: string, state: PlaybackStateDTO, thresholdPercent: number): Promise<VoteSkipStateDTO> {
    if (!state.currentTrackId) {
      return computeVoteSkipState({
        trackId: null,
        stateVersion: state.stateVersion,
        voterIds: [],
        activeParticipantCount: 1,
        thresholdPercent,
      }).voteSkip;
    }

    const [voters, participants] = await Promise.all([
      this.store.getVoteSkipVoters(roomId, state.currentTrackId, state.stateVersion),
      roomRepository.listParticipants(roomId),
    ]);

    const connectedCount = participants.filter((p) => p.isConnected).length || participants.length || 1;
    return computeVoteSkipState({
      trackId: state.currentTrackId,
      stateVersion: state.stateVersion,
      voterIds: voters,
      activeParticipantCount: connectedCount,
      thresholdPercent,
    }).voteSkip;
  }

  async clearVoteSkipForRoom(roomId: string): Promise<VoteSkipStateDTO | null> {
    const room = await roomRepository.findById(roomId);
    if (!room || room.isClosed) return null;
    await this.store.clearVoteSkip(roomId);
    const record = await this.loadOrCreateRecord(roomId);
    return this.getVoteSkipState(roomId, record.state, room.voteSkipThreshold);
  }

  async getRoomSnapshot(roomId: string): Promise<RoomSnapshotDTO> {
    const room = await roomRepository.findById(roomId);
    if (!room) {
      throw new AppError(404, 'NOT_FOUND', 'Room not found');
    }

    const [participants, record, queue, playedTracks, recentMessages] = await Promise.all([
      roomRepository.listParticipants(roomId),
      this.loadOrCreateRecord(roomId),
      queueService.getQueue(roomId),
      roomRepository.listPlayedItems(roomId),
      roomRepository.listRecentMessages(roomId, 50),
    ]);

    const playback: PlaybackStateDTO = { ...record.state, serverNow: Date.now() };
    const voteSkip = await this.getVoteSkipState(roomId, playback, room.voteSkipThreshold);

    return {
      room,
      participants,
      playback,
      queue,
      playedTracks,
      voteSkip,
      recentMessages,
    };
  }

  async play(
    roomId: string,
    userId: string,
    expectedStateVersion?: number,
  ): Promise<{ state: PlaybackStateDTO; advanced?: TrackAdvanceResult }> {
    return this.store.withRoomLock(roomId, async () => {
      const { room, participant } = await roomService.requireRoomAccess(roomId, userId);
      if (!canControlPlayback(participant.role, room)) {
        throw new AppError(403, 'FORBIDDEN', 'Host has restricted playback controls');
      }

      const record = await this.loadOrCreateRecord(roomId);
      this.assertNotStale(record.state.stateVersion, expectedStateVersion);

      if (!record.state.currentTrackId) {
        const advanced = await this.advanceToNextTrackLocked(roomId, record, room.queueMode, room.voteSkipThreshold);
        if (!advanced.currentTrack) {
          throw new AppError(409, 'CONFLICT', 'Queue is empty — add a song to start playback');
        }
        return { state: advanced.playback, advanced };
      }

      const nextState = applyPlayTransition(record.state, Date.now());
      if (nextState !== record.state) {
        await this.saveRecord({ ...record, state: nextState });
      }
      return { state: { ...nextState, serverNow: Date.now() } };
    });
  }

  async pause(
    roomId: string,
    userId: string,
    expectedStateVersion?: number,
  ): Promise<PlaybackStateDTO> {
    return this.store.withRoomLock(roomId, async () => {
      const { room, participant } = await roomService.requireRoomAccess(roomId, userId);
      if (!canControlPlayback(participant.role, room)) {
        throw new AppError(403, 'FORBIDDEN', 'Host has restricted playback controls');
      }

      const record = await this.loadOrCreateRecord(roomId);
      this.assertNotStale(record.state.stateVersion, expectedStateVersion);

      const nextState = applyPauseTransition(record.state, Date.now());
      if (nextState !== record.state) {
        await this.saveRecord({ ...record, state: nextState });
      }
      return { ...nextState, serverNow: Date.now() };
    });
  }

  async seek(
    roomId: string,
    userId: string,
    positionMs: number,
    expectedStateVersion?: number,
  ): Promise<PlaybackStateDTO> {
    return this.store.withRoomLock(roomId, async () => {
      const { room, participant } = await roomService.requireRoomAccess(roomId, userId);
      if (!canControlPlayback(participant.role, room)) {
        throw new AppError(403, 'FORBIDDEN', 'Host has restricted playback controls');
      }

      const record = await this.loadOrCreateRecord(roomId);
      this.assertNotStale(record.state.stateVersion, expectedStateVersion);

      if (!record.state.currentTrackId) {
        throw new AppError(409, 'CONFLICT', 'No track is currently loaded');
      }

      const nextState = applySeekTransition(record.state, positionMs, Date.now());
      await this.saveRecord({ ...record, state: nextState });
      return { ...nextState, serverNow: Date.now() };
    });
  }

  async skip(
    roomId: string,
    userId: string,
    expectedStateVersion?: number,
  ): Promise<TrackAdvanceResult> {
    return this.store.withRoomLock(roomId, async () => {
      const { room, participant } = await roomService.requireRoomAccess(roomId, userId);
      if (!canSkipDirectly(participant.role, room)) {
        const message =
          room.queueMode === 'VOTE_SKIP'
            ? 'Vote-to-skip mode is active — cast a skip vote instead'
            : 'Host has restricted playback controls';
        throw new AppError(403, 'FORBIDDEN', message);
      }

      const record = await this.loadOrCreateRecord(roomId);
      this.assertNotStale(record.state.stateVersion, expectedStateVersion);

      return this.advanceToNextTrackLocked(roomId, record, room.queueMode, room.voteSkipThreshold);
    });
  }

  async previous(
    roomId: string,
    userId: string,
    expectedStateVersion?: number,
  ): Promise<{ state: PlaybackStateDTO; advanced?: TrackAdvanceResult }> {
    return this.store.withRoomLock(roomId, async () => {
      const { room, participant } = await roomService.requireRoomAccess(roomId, userId);
      if (!canControlPlayback(participant.role, room)) {
        throw new AppError(403, 'FORBIDDEN', 'Host has restricted playback controls');
      }

      const record = await this.loadOrCreateRecord(roomId);
      this.assertNotStale(record.state.stateVersion, expectedStateVersion);

      const { previousTrack, previousAddedById, queue } =
        await queueService.stepBackToPreviousTrack(roomId);

      if (!previousTrack) {
        if (!record.state.currentTrackId) {
          throw new AppError(409, 'CONFLICT', 'No track is currently loaded');
        }
        const now = Date.now();
        const restarted: PlaybackStateDTO = {
          ...record.state,
          isPlaying: true,
          positionMs: 0,
          startedAtServerTime: now,
          stateVersion: record.state.stateVersion + 1,
          updatedAt: now,
          serverNow: now,
        };
        await this.saveRecord({ ...record, state: restarted });
        return { state: restarted };
      }

      const oldTrackId = record.state.currentTrackId;
      await this.store.clearVoteSkip(roomId);

      const now = Date.now();
      const nextState: PlaybackStateDTO = {
        roomId,
        currentTrackId: previousTrack.id,
        currentTrack: previousTrack,
        isPlaying: true,
        positionMs: 0,
        startedAtServerTime: now,
        durationMs: previousTrack.durationMs ?? null,
        stateVersion: record.state.stateVersion + 1,
        updatedAt: now,
        serverNow: now,
      };

      await this.saveRecord({
        state: nextState,
        lastTurnUserId: previousAddedById ?? record.lastTurnUserId,
      });

      const [voteSkip, playedTracks] = await Promise.all([
        this.getVoteSkipState(roomId, nextState, room.voteSkipThreshold),
        roomRepository.listPlayedItems(roomId),
      ]);

      return {
        state: nextState,
        advanced: {
          previousTrackId: oldTrackId,
          currentTrack: previousTrack,
          playback: nextState,
          queue,
          playedTracks,
          voteSkip,
        },
      };
    });
  }

  async addTrackAndMaybeStart(
    roomId: string,
    userId: string,
    trackInput: {
      provider: MusicProviderType;
      providerTrackId: string;
      title: string;
      artist: string;
      artworkUrl?: string | null;
      durationMs?: number | null;
      isEmbeddable?: boolean;
    },
  ): Promise<{
    queue: QueueItemDTO[];
    playedTracks: QueueItemDTO[];
    playback: PlaybackStateDTO;
    advanced?: TrackAdvanceResult;
  }> {
    return this.store.withRoomLock(roomId, async () => {
      const { room } = await roomService.requireRoomAccess(roomId, userId);
      const record = await this.loadOrCreateRecord(roomId);

      const { queue } = await queueService.addTrack(
        roomId,
        userId,
        trackInput,
        record.lastTurnUserId,
      );

      if (!record.state.currentTrackId) {
        const advanced = await this.advanceToNextTrackLocked(
          roomId,
          record,
          room.queueMode,
          room.voteSkipThreshold,
        );
        return {
          queue: advanced.queue,
          playedTracks: advanced.playedTracks,
          playback: advanced.playback,
          advanced,
        };
      }

      const playedTracks = await roomRepository.listPlayedItems(roomId);
      return {
        queue,
        playedTracks,
        playback: { ...record.state, serverNow: Date.now() },
      };
    });
  }

  async voteSkip(
    roomId: string,
    userId: string,
  ): Promise<{
    voteSkip: VoteSkipStateDTO;
    skipped: boolean;
    advanced?: TrackAdvanceResult;
  }> {
    return this.store.withRoomLock(roomId, async () => {
      const { room, participant } = await roomService.requireRoomAccess(roomId, userId);
      if (!canVoteSkip(participant.role, room)) {
        throw new AppError(
          403,
          'FORBIDDEN',
          'Host-only mode is active — only the host can skip tracks',
        );
      }

      const record = await this.loadOrCreateRecord(roomId);

      if (!record.state.currentTrackId) {
        throw new AppError(409, 'CONFLICT', 'No track is currently playing');
      }

      const voters = await this.store.addVoteSkip(
        roomId,
        record.state.currentTrackId,
        record.state.stateVersion,
        userId,
      );

      const participants = await roomRepository.listParticipants(roomId);
      const activeCount = participants.filter((p) => p.isConnected).length || participants.length || 1;

      const { voteSkip, thresholdReached } = computeVoteSkipState({
        trackId: record.state.currentTrackId,
        stateVersion: record.state.stateVersion,
        voterIds: voters,
        activeParticipantCount: activeCount,
        thresholdPercent: room.voteSkipThreshold,
      });

      if (thresholdReached) {
        const advanced = await this.advanceToNextTrackLocked(
          roomId,
          record,
          room.queueMode,
          room.voteSkipThreshold,
        );
        return {
          voteSkip: advanced.voteSkip,
          skipped: true,
          advanced,
        };
      }

      return { voteSkip, skipped: false };
    });
  }

  async handleTrackEnded(
    roomId: string,
    trackId: string,
    stateVersion: number,
    requesterUserId?: string,
  ): Promise<{ advanced: boolean; result?: TrackAdvanceResult; state: PlaybackStateDTO }> {
    return this.store.withRoomLock(roomId, async () => {
      const room = await roomRepository.findById(roomId);
      if (!room || room.isClosed) {
        const fallback = await this.loadOrCreateRecord(roomId);
        return { advanced: false, state: fallback.state };
      }

      let requesterRole: 'HOST' | 'PARTICIPANT' | null = null;
      if (requesterUserId) {
        const access = await roomService.requireRoomAccess(roomId, requesterUserId);
        requesterRole = access.participant.role;
      }

      const record = await this.loadOrCreateRecord(roomId);
      if (
        record.state.currentTrackId !== trackId ||
        record.state.stateVersion !== stateVersion
      ) {
        return {
          advanced: false,
          state: { ...record.state, serverNow: Date.now() },
        };
      }

      if (
        requesterUserId &&
        room.queueMode === 'HOST_ONLY' &&
        requesterRole !== 'HOST' &&
        room.ownerId !== requesterUserId
      ) {
        const expectedPos = computeExpectedPositionMs(record.state, Date.now());
        if (
          !record.state.durationMs ||
          (record.state.durationMs > 10_000 && expectedPos + 5_000 < record.state.durationMs)
        ) {
          throw new AppError(
            403,
            'FORBIDDEN',
            'Host-only mode is active — only the host can skip tracks',
          );
        }
      }

      const result = await this.advanceToNextTrackLocked(
        roomId,
        record,
        room.queueMode,
        room.voteSkipThreshold,
      );
      return {
        advanced: true,
        result,
        state: result.playback,
      };
    });
  }

  async adminPlaybackCommand(
    roomId: string,
    action: 'play' | 'pause' | 'skip' | 'previous',
  ): Promise<{ state: PlaybackStateDTO; advanced?: TrackAdvanceResult }> {
    return this.store.withRoomLock(roomId, async () => {
      const room = await roomRepository.findById(roomId);
      if (!room) {
        throw new AppError(404, 'NOT_FOUND', 'Room not found');
      }
      if (room.isClosed) {
        throw new AppError(410, 'ROOM_CLOSED', 'This listening room has been closed');
      }

      const record = await this.loadOrCreateRecord(roomId);

      if (action === 'play') {
        if (!record.state.currentTrackId) {
          const advanced = await this.advanceToNextTrackLocked(
            roomId,
            record,
            room.queueMode,
            room.voteSkipThreshold,
          );
          if (!advanced.currentTrack) {
            throw new AppError(409, 'CONFLICT', 'Queue is empty — add a song to start playback');
          }
          return { state: advanced.playback, advanced };
        }
        const nextState = applyPlayTransition(record.state, Date.now());
        if (nextState !== record.state) {
          await this.saveRecord({ ...record, state: nextState });
        }
        return { state: { ...nextState, serverNow: Date.now() } };
      }

      if (action === 'pause') {
        const nextState = applyPauseTransition(record.state, Date.now());
        if (nextState !== record.state) {
          await this.saveRecord({ ...record, state: nextState });
        }
        return { state: { ...nextState, serverNow: Date.now() } };
      }

      if (action === 'skip') {
        const advanced = await this.advanceToNextTrackLocked(
          roomId,
          record,
          room.queueMode,
          room.voteSkipThreshold,
        );
        return { state: advanced.playback, advanced };
      }

      // previous
      const { previousTrack, previousAddedById, queue } =
        await queueService.stepBackToPreviousTrack(roomId);

      if (!previousTrack) {
        if (!record.state.currentTrackId) {
          throw new AppError(409, 'CONFLICT', 'No track is currently loaded');
        }
        const now = Date.now();
        const restarted: PlaybackStateDTO = {
          ...record.state,
          isPlaying: true,
          positionMs: 0,
          startedAtServerTime: now,
          stateVersion: record.state.stateVersion + 1,
          updatedAt: now,
          serverNow: now,
        };
        await this.saveRecord({ ...record, state: restarted });
        return { state: restarted };
      }

      const oldTrackId = record.state.currentTrackId;
      await this.store.clearVoteSkip(roomId);

      const now = Date.now();
      const nextState: PlaybackStateDTO = {
        roomId,
        currentTrackId: previousTrack.id,
        currentTrack: previousTrack,
        isPlaying: true,
        positionMs: 0,
        startedAtServerTime: now,
        durationMs: previousTrack.durationMs ?? null,
        stateVersion: record.state.stateVersion + 1,
        updatedAt: now,
        serverNow: now,
      };

      await this.saveRecord({
        state: nextState,
        lastTurnUserId: previousAddedById ?? record.lastTurnUserId,
      });

      const [voteSkip, playedTracks] = await Promise.all([
        this.getVoteSkipState(roomId, nextState, room.voteSkipThreshold),
        roomRepository.listPlayedItems(roomId),
      ]);

      return {
        state: nextState,
        advanced: {
          previousTrackId: oldTrackId,
          currentTrack: previousTrack,
          playback: nextState,
          queue,
          playedTracks,
          voteSkip,
        },
      };
    });
  }

  async cleanupRoom(roomId: string): Promise<void> {
    trackTimerService.clear(roomId);
    await this.store.deleteRoomState(roomId);
    await prisma.queueItem.updateMany({
      where: { roomId, status: { in: ['QUEUED', 'PLAYING'] } },
      data: { status: 'REMOVED' },
    });
  }

  private async advanceToNextTrackLocked(
    roomId: string,
    record: StoredPlaybackRecord,
    queueMode: QueueMode,
    voteSkipThreshold: number,
  ): Promise<TrackAdvanceResult> {
    const previousTrackId = record.state.currentTrackId;
    const { nextTrack, nextAddedById, queue } = await queueService.popNextTrack(
      roomId,
      queueMode,
      record.lastTurnUserId,
    );

    await this.store.clearVoteSkip(roomId);

    const now = Date.now();
    const nextState: PlaybackStateDTO = {
      roomId,
      currentTrackId: nextTrack?.id ?? null,
      currentTrack: nextTrack,
      isPlaying: Boolean(nextTrack),
      positionMs: 0,
      startedAtServerTime: now,
      durationMs: nextTrack?.durationMs ?? null,
      stateVersion: record.state.stateVersion + 1,
      updatedAt: now,
      serverNow: now,
    };

    const nextTurnUserId = nextAddedById ?? record.lastTurnUserId;
    await this.saveRecord({
      state: nextState,
      lastTurnUserId: nextTurnUserId,
    });

    const [voteSkip, playedTracks] = await Promise.all([
      this.getVoteSkipState(roomId, nextState, voteSkipThreshold),
      roomRepository.listPlayedItems(roomId),
    ]);

    return {
      previousTrackId,
      currentTrack: nextTrack,
      playback: nextState,
      queue,
      playedTracks,
      voteSkip,
    };
  }
}

export const syncService = new SyncService();
