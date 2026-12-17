import { create } from 'zustand';
import type {
  ChatMessageDTO,
  ChatReactionBroadcast,
  PlaybackStateDTO,
  QueueItemDTO,
  RoomDTO,
  RoomParticipantDTO,
  RoomSnapshotDTO,
  VoteSkipStateDTO,
} from '@listen-together/shared';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface FloatingReaction extends ChatReactionBroadcast {
  expiresAt: number;
}

interface RoomState {
  room: RoomDTO | null;
  participants: RoomParticipantDTO[];
  playback: PlaybackStateDTO | null;
  queue: QueueItemDTO[];
  playedTracks: QueueItemDTO[];
  voteSkip: VoteSkipStateDTO | null;
  messages: ChatMessageDTO[];
  floatingReactions: FloatingReaction[];
  lastAppliedVersion: number;

  connectionStatus: ConnectionStatus;
  clockOffsetMs: number;
  rttMs: number | null;
  driftMs: number;
  autoplayBlocked: boolean;
  playerError: string | null;
  roomClosedReason: string | null;
  actionError: string | null;

  applySnapshot: (snapshot: RoomSnapshotDTO) => void;
  applyPlaybackState: (state: PlaybackStateDTO, force?: boolean) => void;
  setRoom: (room: RoomDTO) => void;
  setParticipants: (participants: RoomParticipantDTO[], newOwnerId?: string) => void;
  setQueue: (queue: QueueItemDTO[], playedTracks?: QueueItemDTO[]) => void;
  setVoteSkip: (voteSkip: VoteSkipStateDTO) => void;
  appendMessage: (msg: ChatMessageDTO) => void;
  addReaction: (reaction: ChatReactionBroadcast) => void;
  removeReaction: (id: string) => void;
  pruneReactions: (now: number) => void;
  setConnectionStatus: (status: ConnectionStatus) => void;
  setClockMetrics: (offsetMs: number, rttMs: number | null) => void;
  setDriftMs: (driftMs: number) => void;
  setAutoplayBlocked: (blocked: boolean) => void;
  setPlayerError: (error: string | null) => void;
  setRoomClosedReason: (reason: string | null) => void;
  setActionError: (error: string | null) => void;
  resetRoom: () => void;
}

export const useRoomStore = create<RoomState>((set, get) => ({
  room: null,
  participants: [],
  playback: null,
  queue: [],
  playedTracks: [],
  voteSkip: null,
  messages: [],
  floatingReactions: [],
  lastAppliedVersion: 0,

  connectionStatus: 'disconnected',
  clockOffsetMs: 0,
  rttMs: null,
  driftMs: 0,
  autoplayBlocked: false,
  playerError: null,
  roomClosedReason: null,
  actionError: null,

  applySnapshot: (snapshot) =>
    set({
      room: snapshot.room,
      participants: snapshot.participants,
      playback: snapshot.playback,
      queue: snapshot.queue,
      playedTracks: snapshot.playedTracks ?? [],
      voteSkip: snapshot.voteSkip,
      messages: snapshot.recentMessages,
      lastAppliedVersion: snapshot.playback.stateVersion,
      roomClosedReason: null,
      playerError: null,
    }),

  applyPlaybackState: (state, force = false) => {
    const current = get().lastAppliedVersion;
    if (!force && state.stateVersion < current) {
      return;
    }
    if (!force && state.stateVersion === current && get().playback?.updatedAt === state.updatedAt) {
      return;
    }
    set({
      playback: state,
      lastAppliedVersion: Math.max(current, state.stateVersion),
    });
  },

  setRoom: (room) => set({ room }),

  setParticipants: (participants, newOwnerId) =>
    set((state) => ({
      participants,
      room:
        state.room && newOwnerId
          ? { ...state.room, ownerId: newOwnerId }
          : state.room,
    })),

  setQueue: (queue, playedTracks) =>
    set((state) => ({
      queue,
      playedTracks: playedTracks ?? state.playedTracks,
    })),

  setVoteSkip: (voteSkip) => set({ voteSkip }),

  appendMessage: (msg) =>
    set((state) => {
      if (state.messages.some((m) => m.id === msg.id)) return state;
      return { messages: [...state.messages.slice(-149), msg] };
    }),

  addReaction: (reaction) =>
    set((state) => {
      if (state.floatingReactions.some((r) => r.id === reaction.id)) {
        return state;
      }
      return {
        floatingReactions: [
          ...state.floatingReactions.slice(-24),
          { ...reaction, expiresAt: Date.now() + 3000 },
        ],
      };
    }),

  removeReaction: (id) =>
    set((state) => ({
      floatingReactions: state.floatingReactions.filter((r) => r.id !== id),
    })),

  pruneReactions: (now) =>
    set((state) => {
      const next = state.floatingReactions.filter((r) => r.expiresAt > now);
      return next.length === state.floatingReactions.length ? state : { floatingReactions: next };
    }),

  setConnectionStatus: (connectionStatus) => set({ connectionStatus }),
  setClockMetrics: (clockOffsetMs, rttMs) => set({ clockOffsetMs, rttMs }),
  setDriftMs: (driftMs) => set({ driftMs }),
  setAutoplayBlocked: (autoplayBlocked) => set({ autoplayBlocked }),
  setPlayerError: (playerError) => set({ playerError }),
  setRoomClosedReason: (roomClosedReason) => set({ roomClosedReason }),
  setActionError: (actionError) => set({ actionError }),

  resetRoom: () =>
    set({
      room: null,
      participants: [],
      playback: null,
      queue: [],
      playedTracks: [],
      voteSkip: null,
      messages: [],
      floatingReactions: [],
      lastAppliedVersion: 0,
      driftMs: 0,
      autoplayBlocked: false,
      playerError: null,
      roomClosedReason: null,
      actionError: null,
    }),
}));
