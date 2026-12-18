export type RoomPrivacy = 'PRIVATE' | 'UNLISTED';

export type QueueMode = 'FCFS' | 'TAKE_TURNS' | 'VOTE_SKIP' | 'HOST_ONLY';

export type PlaylistPlaybackPermission = 'EVERYONE' | 'HOST_ONLY';

export type ParticipantRole = 'HOST' | 'PARTICIPANT';

export type MusicProviderType = 'YOUTUBE' | 'UPLOAD';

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
  maxParticipants: number;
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
  maxParticipants: number;
  allowParticipantControl: boolean;
  allowParticipantQueue: boolean;
  sourcePlaylistId?: string | null;
  isClosed: boolean;
  createdAt: string;
}

export interface GiphyStickerDTO {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
  width?: number;
  height?: number;
}

export interface ChatMessageDTO {
  id: string;
  roomId: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl: string | null;
  message: string;
  type: ChatMessageType;
  sticker?: GiphyStickerDTO | null;
  createdAt: string;
}

export interface RoomSnapshotDTO {
  room: RoomDTO;
  participants: RoomParticipantDTO[];
  playback: PlaybackStateDTO;
  queue: QueueItemDTO[];
  playedTracks?: QueueItemDTO[];
  voteSkip: VoteSkipStateDTO;
  recentMessages: ChatMessageDTO[];
}

export interface AdminParticipantSummaryDTO {
  id: string;
  userId: string;
  displayName: string;
  role: ParticipantRole;
  isConnected: boolean;
  joinedAt: string;
  lastSeenAt: string;
}

export interface AdminRoomSummaryDTO {
  id: string;
  name: string;
  inviteCode: string;
  privacy: RoomPrivacy;
  queueMode: QueueMode;
  maxParticipants: number;
  isClosed: boolean;
  createdAt: string;
  hostId: string;
  hostName: string;
  hostConnected: boolean;
  connectedCount: number;
  participantCount: number;
  isPlaying: boolean;
  currentTrackTitle: string | null;
  currentTrackProvider: MusicProviderType | null;
  queuedCount: number;
  playedCount: number;
  chatMessageCount: number;
  uploadedFilesCount: number;
  uploadedBytes: number;
  participants: AdminParticipantSummaryDTO[];
}

export interface AdminUserSummaryDTO {
  id: string;
  displayName: string;
  isGuest: boolean;
  isConnected: boolean;
  isHost: boolean;
  activeRoomsCount: number;
  hostedRoomsCount: number;
  roomNames: string[];
  tracksAddedCount: number;
  chatMessagesCount: number;
  createdAt: string;
}

export interface AdminOverviewStatsDTO {
  activeRooms: number;
  closedRooms: number;
  totalRooms: number;
  playingRooms: number;
  activeHosts: number;
  connectedHosts: number;
  connectedPeople: number;
  totalParticipantsInActiveRooms: number;
  liveSockets: number;
  totalUsers: number;
  tracksQueued: number;
  tracksPlayed: number;
  totalTracksHandled: number;
  totalChatMessages: number;
  uploadedMediaCount: number;
  uploadedMediaBytes: number;
  serverUptimeSeconds: number;
  memoryRssMb: number;
  databaseMode: 'postgres' | 'in-memory';
  generatedAt: string;
}

export interface AdminDashboardDTO {
  overview: AdminOverviewStatsDTO;
  rooms: AdminRoomSummaryDTO[];
  users: AdminUserSummaryDTO[];
}

export interface AdminMediaSummaryDTO {
  fileId: string;
  originalName: string;
  kind: 'audio' | 'video';
  mimeType: string;
  sizeBytes: number;
  uploadedByUserId: string;
  createdAt: string;
}

export interface AdminRoomDetailDTO {
  room: RoomDTO;
  hostName: string;
  hostConnected: boolean;
  participants: AdminParticipantSummaryDTO[];
  playback: PlaybackStateDTO | null;
  queue: QueueItemDTO[];
  playedTracks: QueueItemDTO[];
  messages: ChatMessageDTO[];
  mediaFiles: AdminMediaSummaryDTO[];
}

export interface AdminProfileDTO {
  username: string;
  email: string | null;
}

export interface AdminAuthStatusDTO {
  setupRequired: boolean;
  envConfigured: boolean;
}

export interface SavedPlaylistTrackDTO {
  id: string;
  playlistId: string;
  track: TrackDTO;
  position: number;
  addedAt: string;
}

export interface SavedPlaylistDTO {
  id: string;
  ownerId: string;
  name: string;
  description: string | null;
  playbackPermission: PlaylistPlaybackPermission;
  trackCount: number;
  tracks: SavedPlaylistTrackDTO[];
  createdAt: string;
  updatedAt: string;
}
