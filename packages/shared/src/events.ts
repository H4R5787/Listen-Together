import type {
  ChatMessageDTO,
  GiphyStickerDTO,
  MusicProviderType,
  PlaybackStateDTO,
  QueueItemDTO,
  RoomDTO,
  RoomParticipantDTO,
  RoomSnapshotDTO,
  TrackDTO,
  VoteSkipStateDTO,
} from './types.js';

export type ErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'INVALID_INPUT'
  | 'INVALID_INVITE_CODE'
  | 'ROOM_CLOSED'
  | 'ROOM_FULL'
  | 'STALE_STATE'
  | 'RATE_LIMITED'
  | 'CONFLICT'
  | 'NAME_TAKEN'
  | 'MUSIC_PROVIDER_NOT_CONFIGURED'
  | 'MUSIC_PROVIDER_ERROR'
  | 'STICKER_PROVIDER_NOT_CONFIGURED'
  | 'TRACK_NOT_EMBEDDABLE'
  | 'INTERNAL_ERROR';

export interface SocketErrorPayload {
  code: ErrorCode;
  message: string;
}

export type SocketAck<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: SocketErrorPayload };

export interface SyncPongPayload {
  clientSendTime: number;
  serverReceiveTime: number;
  serverSendTime: number;
}

export interface ChatReactionBroadcast {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  emoji: string;
  createdAt: string;
}

export interface ClientToServerEvents {
  'room:join': (
    payload: { roomId: string; inviteCode?: string },
    ack?: (res: SocketAck<RoomSnapshotDTO>) => void,
  ) => void;
  'room:leave': (
    payload: { roomId: string },
    ack?: (res: SocketAck<{ left: boolean }>) => void,
  ) => void;
  'playback:play': (
    payload: { roomId: string; expectedStateVersion?: number },
    ack?: (res: SocketAck<PlaybackStateDTO>) => void,
  ) => void;
  'playback:pause': (
    payload: { roomId: string; expectedStateVersion?: number },
    ack?: (res: SocketAck<PlaybackStateDTO>) => void,
  ) => void;
  'playback:seek': (
    payload: { roomId: string; positionMs: number; expectedStateVersion?: number },
    ack?: (res: SocketAck<PlaybackStateDTO>) => void,
  ) => void;
  'playback:skip': (
    payload: { roomId: string; expectedStateVersion?: number },
    ack?: (res: SocketAck<PlaybackStateDTO>) => void,
  ) => void;
  'playback:previous': (
    payload: { roomId: string; expectedStateVersion?: number },
    ack?: (res: SocketAck<PlaybackStateDTO>) => void,
  ) => void;
  'playback:trackEnded': (
    payload: { roomId: string; trackId: string; stateVersion: number },
    ack?: (res: SocketAck<PlaybackStateDTO>) => void,
  ) => void;
  'queue:add': (
    payload: {
      roomId: string;
      track: {
        provider: MusicProviderType;
        providerTrackId: string;
        title: string;
        artist: string;
        artworkUrl?: string | null;
        durationMs?: number | null;
        isEmbeddable?: boolean;
      };
    },
    ack?: (
      res: SocketAck<{
        queue: QueueItemDTO[];
        playedTracks?: QueueItemDTO[];
        playback: PlaybackStateDTO;
      }>,
    ) => void,
  ) => void;
  'queue:remove': (
    payload: { roomId: string; queueItemId: string },
    ack?: (res: SocketAck<QueueItemDTO[]>) => void,
  ) => void;
  'queue:reorder': (
    payload: { roomId: string; queueItemId: string; targetIndex: number },
    ack?: (res: SocketAck<QueueItemDTO[]>) => void,
  ) => void;
  'queue:voteSkip': (
    payload: { roomId: string },
    ack?: (res: SocketAck<{ voteSkip: VoteSkipStateDTO; skipped: boolean }>) => void,
  ) => void;
  'chat:send': (
    payload: { roomId: string; message: string },
    ack?: (res: SocketAck<ChatMessageDTO>) => void,
  ) => void;
  'chat:sendSticker': (
    payload: { roomId: string; sticker: GiphyStickerDTO },
    ack?: (res: SocketAck<ChatMessageDTO>) => void,
  ) => void;
  'chat:reaction': (
    payload: { roomId: string; emoji: string },
    ack?: (res: SocketAck<ChatReactionBroadcast>) => void,
  ) => void;
  'sync:request': (
    payload: { roomId: string },
    ack?: (res: SocketAck<PlaybackStateDTO>) => void,
  ) => void;
  'sync:ping': (
    payload: { clientSendTime: number },
    ack?: (res: SyncPongPayload) => void,
  ) => void;
}

export interface ServerToClientEvents {
  'room:state': (payload: RoomSnapshotDTO) => void;
  'room:participantJoined': (payload: {
    roomId: string;
    participant: RoomParticipantDTO;
    participants: RoomParticipantDTO[];
  }) => void;
  'room:participantLeft': (payload: {
    roomId: string;
    userId: string;
    newOwnerId?: string;
    participants: RoomParticipantDTO[];
  }) => void;
  'room:settingsUpdated': (payload: { room: RoomDTO }) => void;
  'room:closed': (payload: { roomId: string; reason: string }) => void;
  'playback:state': (payload: PlaybackStateDTO) => void;
  'playback:trackChanged': (payload: {
    roomId: string;
    previousTrackId: string | null;
    currentTrack: TrackDTO | null;
    playback: PlaybackStateDTO;
    voteSkip: VoteSkipStateDTO;
  }) => void;
  'queue:updated': (payload: {
    roomId: string;
    queue: QueueItemDTO[];
    playedTracks?: QueueItemDTO[];
  }) => void;
  'queue:voteUpdated': (payload: { roomId: string; voteSkip: VoteSkipStateDTO }) => void;
  'chat:message': (payload: ChatMessageDTO) => void;
  'chat:reaction': (payload: ChatReactionBroadcast) => void;
  'sync:response': (payload: PlaybackStateDTO) => void;
  error: (payload: SocketErrorPayload) => void;
}
