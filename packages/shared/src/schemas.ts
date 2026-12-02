import { z } from 'zod';

export const roomPrivacySchema = z.enum(['PRIVATE', 'UNLISTED']);
export const queueModeSchema = z.enum(['FCFS', 'TAKE_TURNS', 'VOTE_SKIP']);

export const guestAuthSchema = z.object({
  displayName: z.string().trim().min(1, 'Display name is required').max(32, 'Max 32 characters'),
  avatarUrl: z.string().url().max(500).nullable().optional(),
});

export const createRoomSchema = z.object({
  name: z.string().trim().min(1, 'Room name is required').max(64, 'Max 64 characters'),
  privacy: roomPrivacySchema.default('PRIVATE'),
  queueMode: queueModeSchema.default('FCFS'),
  voteSkipThreshold: z.number().int().min(10).max(100).default(60),
  allowParticipantControl: z.boolean().default(true),
  allowParticipantQueue: z.boolean().default(true),
});

export const joinRoomSchema = z.object({
  inviteCode: z.string().trim().min(4).max(32),
});

export const updateRoomSettingsSchema = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    privacy: roomPrivacySchema.optional(),
    queueMode: queueModeSchema.optional(),
    voteSkipThreshold: z.number().int().min(10).max(100).optional(),
    allowParticipantControl: z.boolean().optional(),
    allowParticipantQueue: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one setting must be provided',
  });

export const trackInputSchema = z.object({
  provider: z.literal('YOUTUBE').default('YOUTUBE'),
  providerTrackId: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{11}$/, 'Invalid YouTube video ID'),
  title: z.string().trim().min(1).max(200),
  artist: z.string().trim().min(1).max(120),
  artworkUrl: z.string().url().max(500).nullable().optional(),
  durationMs: z.number().int().min(0).max(86_400_000).nullable().optional(),
  isEmbeddable: z.boolean().default(true),
});

export const roomJoinPayloadSchema = z.object({
  roomId: z.string().uuid(),
  inviteCode: z.string().trim().min(4).max(32).optional(),
});

export const roomLeavePayloadSchema = z.object({
  roomId: z.string().uuid(),
});

export const playbackControlSchema = z.object({
  roomId: z.string().uuid(),
  expectedStateVersion: z.number().int().nonnegative().optional(),
});

export const playbackSeekSchema = z.object({
  roomId: z.string().uuid(),
  positionMs: z.number().min(0).max(86_400_000),
  expectedStateVersion: z.number().int().nonnegative().optional(),
});

export const playbackTrackEndedSchema = z.object({
  roomId: z.string().uuid(),
  trackId: z.string().uuid(),
  stateVersion: z.number().int().nonnegative(),
});

export const queueAddPayloadSchema = z.object({
  roomId: z.string().uuid(),
  track: trackInputSchema,
});

export const queueRemovePayloadSchema = z.object({
  roomId: z.string().uuid(),
  queueItemId: z.string().uuid(),
});

export const queueReorderPayloadSchema = z.object({
  roomId: z.string().uuid(),
  queueItemId: z.string().uuid(),
  targetIndex: z.number().int().min(0),
});

export const queueVoteSkipPayloadSchema = z.object({
  roomId: z.string().uuid(),
});

export const chatSendPayloadSchema = z.object({
  roomId: z.string().uuid(),
  message: z.string().trim().min(1).max(500),
});

export const ALLOWED_REACTIONS = ['🔥', '❤️', '🎧', '👏', '✨', '😮'] as const;

export const chatReactionPayloadSchema = z.object({
  roomId: z.string().uuid(),
  emoji: z.enum(ALLOWED_REACTIONS),
});

export const syncRequestPayloadSchema = z.object({
  roomId: z.string().uuid(),
});

export const syncPingPayloadSchema = z.object({
  clientSendTime: z.number().finite().positive(),
});
