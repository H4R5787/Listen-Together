export type RoomPrivacy = 'PRIVATE' | 'UNLISTED';

export type QueueMode = 'FCFS' | 'TAKE_TURNS' | 'VOTE_SKIP';

export type ParticipantRole = 'HOST' | 'PARTICIPANT';

export type MusicProviderType = 'YOUTUBE';

export type ChatMessageType = 'TEXT' | 'REACTION' | 'SYSTEM';

export interface UserDTO {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  isGuest: boolean;
  createdAt: string;
}

export interface TrackDTO {
  id: string;
  provider: MusicProviderType;
  providerTrackId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  durationMs: number | null;
  isEmbeddable: boolean;
}

export interface MusicSearchResult {
  provider: MusicProviderType;
  providerTrackId: string;
  title: string;
  artist: string;
  artworkUrl: string | null;
  durationMs: number | null;
  isEmbeddable: boolean;
}

export interface QueueItemDTO {
  id: string;
  roomId: string;
  track: TrackDTO;
  addedById: string;
  addedByName: string;
  position: number;
  createdAt: string;
}

export interface RoomParticipantDTO {
  id: string;
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  role: ParticipantRole;
  isConnected: boolean;
  joinedAt: string;
  lastSeenAt: string;
}

export interface PlaybackStateDTO {
  roomId: string;
  currentTrackId: string | null;
  currentTrack: TrackDTO | null;
  isPlaying: boolean;
  positionMs: number;
  startedAtServerTime: number;
  durationMs: number | null;
  stateVersion: number;
  updatedAt: number;
  serverNow: number;
}

export interface VoteSkipStateDTO {
  trackId: string | null;
  stateVersion: number;
  voterIds: string[];
  voteCount: number;
  requiredVotes: number;
  thresholdPercent: number;
}

export interface RoomSettingsDTO {
  name: string;
  privacy: RoomPrivacy;
  queueMode: QueueMode;
  voteSkipThreshold: number;
  allowParticipantControl: boolean;
  allowParticipantQueue: boolean;
}

export interface RoomDTO {
  id: string;
  name: string;
  ownerId: string;
  inviteCode: string;
  privacy: RoomPrivacy;
  queueMode: QueueMode;
  voteSkipThreshold: number;
  allowParticipantControl: boolean;
  allowParticipantQueue: boolean;
  isClosed: boolean;
  createdAt: string;
}

export interface ChatMessageDTO {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string | null;
  message: string;
  type: ChatMessageType;
  createdAt: string;
}

export interface RoomSnapshotDTO {
  room: RoomDTO;
  participants: RoomParticipantDTO[];
  playback: PlaybackStateDTO;
  queue: QueueItemDTO[];
  voteSkip: VoteSkipStateDTO;
  recentMessages: ChatMessageDTO[];
}
