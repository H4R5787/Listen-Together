import { z } from 'zod';

export const roomPrivacySchema = z.enum(['PRIVATE', 'UNLISTED']);
export const queueModeSchema = z.enum(['FCFS', 'TAKE_TURNS', 'VOTE_SKIP', 'HOST_ONLY']);
export const playlistPlaybackPermissionSchema = z.enum(['EVERYONE', 'HOST_ONLY']);

export const guestAuthSchema = z.object({
  displayName: z.string().trim().min(1, 'Display name is required').max(32, 'Max 32 characters'),
  avatarUrl: z.string().url().max(500).nullable().optional(),
});

export const MIN_ROOM_PARTICIPANTS = 2;
export const MAX_ROOM_PARTICIPANTS = 100;
export const DEFAULT_ROOM_PARTICIPANTS = 10;
export const ROOM_CAPACITY_PRESETS = [8, 10, 15, 25, 50] as const;

export const createRoomSchema = z.object({
  name: z.string().trim().min(1, 'Room name is required').max(64, 'Max 64 characters'),
  privacy: roomPrivacySchema.default('PRIVATE'),
  queueMode: queueModeSchema.default('FCFS'),
  voteSkipThreshold: z.number().int().min(10).max(100).default(60),
  maxParticipants: z
    .number()
    .int()
    .min(MIN_ROOM_PARTICIPANTS)
    .max(MAX_ROOM_PARTICIPANTS)
    .default(DEFAULT_ROOM_PARTICIPANTS),
  allowParticipantControl: z.boolean().default(true),
  allowParticipantQueue: z.boolean().default(true),
  sourcePlaylistId: z.string().uuid().nullable().optional(),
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
    maxParticipants: z
      .number()
      .int()
      .min(MIN_ROOM_PARTICIPANTS)
      .max(MAX_ROOM_PARTICIPANTS)
      .optional(),
    allowParticipantControl: z.boolean().optional(),
    allowParticipantQueue: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one setting must be provided',
  });

export const YOUTUBE_TRACK_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
export const UPLOAD_TRACK_ID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(mp3|mp4|m4a|wav|ogg|webm)$/i;

export function isSafeHttpUrl(rawUrl: string): boolean {
  return /^https?:\/\/[^\s\\<>'"]+$/i.test(rawUrl.trim());
}

export const trackInputSchema = z
  .object({
    provider: z.enum(['YOUTUBE', 'UPLOAD']).default('YOUTUBE'),
    providerTrackId: z.string().trim().min(1).max(64),
    title: z.string().trim().min(1).max(200),
    artist: z.string().trim().min(1).max(120),
    artworkUrl: z
      .string()
      .url()
      .max(500)
      .refine(isSafeHttpUrl, 'Artwork URL must use HTTP or HTTPS')
      .nullable()
      .optional(),
    durationMs: z.number().int().min(0).max(86_400_000).nullable().optional(),
    isEmbeddable: z.boolean().default(true),
  })
  .superRefine((data, ctx) => {
    if (data.provider === 'YOUTUBE' && !YOUTUBE_TRACK_ID_REGEX.test(data.providerTrackId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['providerTrackId'],
        message: 'Invalid YouTube video ID',
      });
    }
    if (data.provider === 'UPLOAD' && !UPLOAD_TRACK_ID_REGEX.test(data.providerTrackId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['providerTrackId'],
        message: 'Invalid uploaded media identifier',
      });
    }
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

const GIPHY_MEDIA_HOST_REGEX = /^(?:media\d*|i)\.giphy\.com$/i;

const ALLOWED_GIPHY_URL_REGEX =
  /^https:\/\/(?:media\d*|i)\.giphy\.com\/[^\s\\<>'"]*$/i;

export function isAllowedGiphyStickerUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!ALLOWED_GIPHY_URL_REGEX.test(trimmed)) return false;
  const authorityEnd = trimmed.indexOf('/', 8);
  if (authorityEnd <= 8) return false;
  const authority = trimmed.slice(8, authorityEnd);
  if (authority.includes('@') || authority.includes(':')) return false;
  return GIPHY_MEDIA_HOST_REGEX.test(authority);
}

export const giphyStickerSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/, 'Invalid GIPHY sticker ID'),
  title: z.string().trim().max(100).default('GIPHY Sticker'),
  previewUrl: z
    .string()
    .trim()
    .max(380)
    .refine(isAllowedGiphyStickerUrl, 'Invalid GIPHY sticker preview URL'),
  url: z
    .string()
    .trim()
    .max(380)
    .refine(isAllowedGiphyStickerUrl, 'Invalid GIPHY sticker URL'),
  width: z.number().int().positive().max(2000).optional(),
  height: z.number().int().positive().max(2000).optional(),
});

export const chatSendStickerPayloadSchema = z.object({
  roomId: z.string().uuid(),
  sticker: giphyStickerSchema,
});

const STICKER_PREFIX = '[sticker:';

export function serializeStickerMessage(sticker: {
  id: string;
  title: string;
  url: string;
}): string {
  const safeId = sticker.id.replace(/[|\]]/g, '').slice(0, 64);
  const safeUrl = sticker.url.replace(/[|\]]/g, '').slice(0, 360);
  const maxTitleLen = Math.max(0, 500 - STICKER_PREFIX.length - safeId.length - safeUrl.length - 3);
  const safeTitle = (sticker.title || 'Sticker').replace(/[|\]]/g, ' ').trim().slice(0, maxTitleLen);
  return `${STICKER_PREFIX}${safeId}|${safeUrl}|${safeTitle}]`;
}

export function parseStickerMessage(rawMessage: string): {
  id: string;
  title: string;
  previewUrl: string;
  url: string;
} | null {
  if (!rawMessage.startsWith(STICKER_PREFIX) || !rawMessage.endsWith(']')) {
    return null;
  }
  const inner = rawMessage.slice(STICKER_PREFIX.length, -1);
  const firstPipe = inner.indexOf('|');
  const secondPipe = firstPipe >= 0 ? inner.indexOf('|', firstPipe + 1) : -1;
  if (firstPipe <= 0 || secondPipe <= firstPipe + 1) {
    return null;
  }
  const id = inner.slice(0, firstPipe).trim();
  const url = inner.slice(firstPipe + 1, secondPipe).trim();
  const title = inner.slice(secondPipe + 1).trim() || 'Sticker';
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || !isAllowedGiphyStickerUrl(url)) {
    return null;
  }
  return {
    id,
    title,
    previewUrl: url,
    url,
  };
}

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

export const adminSetupSchema = z.object({
  username: z
    .string()
    .trim()
    .min(2, 'Admin username must be at least 2 characters')
    .max(64, 'Max 64 characters')
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      'Username can contain letters, numbers, dots, underscores, or hyphens',
    ),
  email: z
    .string()
    .trim()
    .email('Please enter a valid admin email')
    .max(254, 'Max 254 characters')
    .optional()
    .or(z.literal('')),
  passcode: z
    .string()
    .min(8, 'Admin password must be at least 8 characters')
    .max(128, 'Max 128 characters'),
});

export const adminLoginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'Username or email is required')
    .max(254, 'Max 254 characters'),
  passcode: z
    .string()
    .min(8, 'Admin password must be at least 8 characters')
    .max(128, 'Max 128 characters'),
});

export const adminPlaybackActionSchema = z.object({
  action: z.enum(['play', 'pause', 'skip', 'previous']),
});

export const adminAnnounceSchema = z.object({
  message: z.string().trim().min(1, 'Announcement cannot be empty').max(400, 'Max 400 characters'),
});

export const firebaseAuthExchangeSchema = z.object({
  idToken: z.string().trim().min(20, 'Valid Firebase ID token is required').max(8192),
  displayName: z.string().trim().min(1).max(32).optional(),
});

export const updateProfileDisplayNameSchema = z.object({
  displayName: z.string().trim().min(1, 'Display name is required').max(32, 'Max 32 characters'),
});

export const createPlaylistSchema = z.object({
  name: z.string().trim().min(1, 'Playlist name is required').max(64, 'Max 64 characters'),
  description: z.string().trim().max(200, 'Max 200 characters').nullable().optional(),
  playbackPermission: playlistPlaybackPermissionSchema.default('EVERYONE'),
  tracks: z.array(trackInputSchema).max(100).optional(),
});

export const updatePlaylistSchema = z
  .object({
    name: z.string().trim().min(1, 'Playlist name is required').max(64, 'Max 64 characters').optional(),
    description: z.string().trim().max(200, 'Max 200 characters').nullable().optional(),
    playbackPermission: playlistPlaybackPermissionSchema.optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.description !== undefined ||
      data.playbackPermission !== undefined,
    {
      message: 'At least one playlist field must be updated',
    },
  );

export const addPlaylistTrackSchema = z.object({
  track: trackInputSchema,
});

export const addPlaylistTracksBatchSchema = z.object({
  tracks: z.array(trackInputSchema).min(1).max(100),
});
