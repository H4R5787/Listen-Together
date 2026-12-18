import type {
  AdminAuthStatusDTO,
  AdminDashboardDTO,
  AdminProfileDTO,
  AdminRoomDetailDTO,
  ChatMessageDTO,
  GiphyStickerDTO,
  MusicSearchResult,
  PlaylistPlaybackPermission,
  QueueItemDTO,
  RoomDTO,
  RoomParticipantDTO,
  RoomPrivacy,
  RoomSnapshotDTO,
  SavedPlaylistDTO,
  QueueMode,
  UserDTO,
} from '@listen-together/shared';
import { useAdminStore } from '../stores/adminStore';
import { useAuthStore } from '../stores/authStore';

function resolveApiBase(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  if (!value) return '';
  if (value.includes('localhost:4000') || value.includes('127.0.0.1:4000')) {
    return '';
  }
  if (
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1' &&
    (value.includes('localhost') || value.includes('127.0.0.1'))
  ) {
    return '';
  }
  return value;
}

const API_BASE = resolveApiBase(import.meta.env.VITE_API_URL);

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().token;
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
    credentials: 'include',
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = data?.error?.code ?? 'INTERNAL_ERROR';
    const message = data?.error?.message ?? `Request failed (${res.status})`;
    if (res.status === 401) {
      useAuthStore.getState().clearSession();
    }
    throw new ApiError(res.status, code, message);
  }

  return data as T;
}

async function adminRequest<T>(path: string, init: RequestInit = {}, token?: string | null): Promise<T> {
  const activeToken = token ?? useAdminStore.getState().adminToken;
  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (activeToken) {
    headers.set('Authorization', `Bearer ${activeToken}`);
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const code = data?.error?.code ?? 'INTERNAL_ERROR';
    const message = data?.error?.message ?? `Request failed (${res.status})`;
    if (res.status === 401 && activeToken) {
      useAdminStore.getState().clearAdminToken();
    }
    throw new ApiError(res.status, code, message);
  }

  return data as T;
}

export const api = {
  createGuestSession(displayName: string, avatarUrl?: string | null) {
    return request<{ user: UserDTO; token: string }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ displayName, avatarUrl }),
    });
  },

  exchangeFirebaseSession(idToken: string, displayName?: string) {
    return request<{ user: UserDTO; token: string }>('/api/auth/firebase', {
      method: 'POST',
      body: JSON.stringify({ idToken, displayName }),
    });
  },

  updateProfileDisplayName(displayName: string) {
    return request<{ user: UserDTO; token: string }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify({ displayName }),
    });
  },

  logoutAccountSession() {
    return request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    });
  },

  getMe() {
    return request<{ user: UserDTO }>('/api/auth/me');
  },

  listPlaylists() {
    return request<{ playlists: SavedPlaylistDTO[] }>('/api/playlists');
  },

  createPlaylist(input: {
    name: string;
    description?: string | null;
    playbackPermission?: PlaylistPlaybackPermission;
    tracks?: MusicSearchResult[];
  }) {
    return request<{ playlist: SavedPlaylistDTO }>('/api/playlists', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updatePlaylist(
    playlistId: string,
    input: {
      name?: string;
      description?: string | null;
      playbackPermission?: PlaylistPlaybackPermission;
    },
  ) {
    return request<{ playlist: SavedPlaylistDTO; syncedRoomCount?: number }>(
      `/api/playlists/${encodeURIComponent(playlistId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(input),
      },
    );
  },

  deletePlaylist(playlistId: string) {
    return request<{ deleted: boolean }>(`/api/playlists/${encodeURIComponent(playlistId)}`, {
      method: 'DELETE',
    });
  },

  addTrackToPlaylist(playlistId: string, track: MusicSearchResult) {
    return request<{ playlist: SavedPlaylistDTO; addedCount: number }>(
      `/api/playlists/${encodeURIComponent(playlistId)}/tracks`,
      {
        method: 'POST',
        body: JSON.stringify({ track }),
      },
    );
  },

  addTracksToPlaylist(playlistId: string, tracks: MusicSearchResult[]) {
    return request<{ playlist: SavedPlaylistDTO; addedCount: number }>(
      `/api/playlists/${encodeURIComponent(playlistId)}/tracks/batch`,
      {
        method: 'POST',
        body: JSON.stringify({ tracks }),
      },
    );
  },

  removeTrackFromPlaylist(playlistId: string, itemId: string) {
    return request<{ playlist: SavedPlaylistDTO }>(
      `/api/playlists/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(itemId)}`,
      {
        method: 'DELETE',
      },
    );
  },

  async uploadPlaylistMedia(file: File, durationMs?: number | null) {
    const token = useAuthStore.getState().token;
    const headers = new Headers();
    headers.set('Content-Type', file.type || 'application/octet-stream');
    headers.set('X-File-Name', encodeURIComponent(file.name));
    if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0) {
      headers.set('X-Duration-Ms', String(Math.round(durationMs)));
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(`${API_BASE}/api/playlists/media`, {
      method: 'POST',
      headers,
      body: file,
      credentials: 'include',
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = data?.error?.code ?? 'INTERNAL_ERROR';
      const message = data?.error?.message ?? `Upload failed (${res.status})`;
      if (res.status === 401) {
        useAuthStore.getState().clearSession();
      }
      throw new ApiError(res.status, code, message);
    }

    return data as {
      track: MusicSearchResult;
      media: { fileId: string; kind: 'audio' | 'video'; mimeType: string; sizeBytes: number };
    };
  },

  createRoom(input: {
    name: string;
    privacy: RoomPrivacy;
    queueMode: QueueMode;
    voteSkipThreshold: number;
    maxParticipants?: number;
    allowParticipantControl: boolean;
    allowParticipantQueue: boolean;
    sourcePlaylistId?: string | null;
  }) {
    return request<{ room: RoomDTO; inviteLink: string }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  joinRoomByCode(inviteCode: string) {
    return request<{ room: RoomDTO; participant: RoomParticipantDTO }>('/api/rooms/join-by-code', {
      method: 'POST',
      body: JSON.stringify({ inviteCode }),
    });
  },

  joinRoomById(roomId: string, inviteCode?: string) {
    return request<{ room: RoomDTO; participant: RoomParticipantDTO }>(
      `/api/rooms/${roomId}/join`,
      {
        method: 'POST',
        body: JSON.stringify({ inviteCode }),
      },
    );
  },

  getRoomSnapshot(roomId: string) {
    return request<RoomSnapshotDTO & { inviteLink: string }>(`/api/rooms/${roomId}`);
  },

  updateRoomSettings(
    roomId: string,
    settings: Partial<{
      name: string;
      privacy: RoomPrivacy;
      queueMode: QueueMode;
      voteSkipThreshold: number;
      maxParticipants: number;
      allowParticipantControl: boolean;
      allowParticipantQueue: boolean;
    }>,
  ) {
    return request<{ room: RoomDTO; queue: QueueItemDTO[]; inviteLink: string }>(
      `/api/rooms/${roomId}/settings`,
      {
        method: 'PATCH',
        body: JSON.stringify(settings),
      },
    );
  },

  leaveRoom(roomId: string) {
    return request<{ left: boolean; newOwnerId?: string }>(`/api/rooms/${roomId}/leave`, {
      method: 'POST',
    });
  },

  closeRoom(roomId: string) {
    return request<{ closed: boolean }>(`/api/rooms/${roomId}`, {
      method: 'DELETE',
    });
  },

  getMusicStatus() {
    return request<{
      provider: string;
      searchConfigured: boolean;
      urlResolveSupported: boolean;
    }>('/api/music/status');
  },

  suggestMusicKeywords(query: string, limit = 8) {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    if (typeof navigator !== 'undefined' && navigator.language) {
      const [lang, region] = navigator.language.split('-');
      if (lang && /^[a-z]{2}$/i.test(lang)) {
        params.set('hl', lang.toLowerCase());
      }
      if (region && /^[a-z]{2}$/i.test(region)) {
        params.set('gl', region.toUpperCase());
      }
    }
    return request<{ suggestions: string[] }>(`/api/music/suggest?${params.toString()}`);
  },

  searchMusic(query: string, limit = 12) {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    return request<{
      results: MusicSearchResult[];
      providerStatus: {
        provider: string;
        searchConfigured: boolean;
        urlResolveSupported: boolean;
      };
    }>(`/api/music/search?${params.toString()}`);
  },

  resolveMusicUrl(url: string) {
    const params = new URLSearchParams({ url });
    return request<{ track: MusicSearchResult }>(`/api/music/resolve?${params.toString()}`);
  },

  async uploadRoomMedia(roomId: string, file: File, durationMs?: number | null) {
    const token = useAuthStore.getState().token;
    const headers = new Headers();
    headers.set('Content-Type', file.type || 'application/octet-stream');
    headers.set('X-File-Name', encodeURIComponent(file.name));
    if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0) {
      headers.set('X-Duration-Ms', String(Math.round(durationMs)));
    }
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(`${API_BASE}/api/rooms/${roomId}/media`, {
      method: 'POST',
      headers,
      body: file,
      credentials: 'include',
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const code = data?.error?.code ?? 'INTERNAL_ERROR';
      const message = data?.error?.message ?? `Upload failed (${res.status})`;
      if (res.status === 401) {
        useAuthStore.getState().clearSession();
      }
      throw new ApiError(res.status, code, message);
    }

    return data as {
      track: MusicSearchResult;
      media: { fileId: string; kind: 'audio' | 'video'; mimeType: string; sizeBytes: number };
    };
  },

  getRoomMediaUrl(roomId: string, fileId: string) {
    return request<{ streamUrl: string; kind: 'audio' | 'video'; mimeType: string }>(
      `/api/rooms/${roomId}/media/${encodeURIComponent(fileId)}/url`,
    );
  },

  getStickerStatus() {
    return request<{ configured: boolean }>('/api/stickers/status');
  },

  getTrendingStickers(limit = 24) {
    const params = new URLSearchParams({ limit: String(limit) });
    return request<{ stickers: GiphyStickerDTO[] }>(`/api/stickers/trending?${params.toString()}`);
  },

  searchStickers(query: string, limit = 24) {
    const params = new URLSearchParams({ q: query, limit: String(limit) });
    return request<{ stickers: GiphyStickerDTO[] }>(`/api/stickers/search?${params.toString()}`);
  },

  getAdminAuthStatus() {
    return adminRequest<AdminAuthStatusDTO>('/api/admin/auth/status');
  },

  setupAdmin(input: { username: string; email?: string; passcode: string }) {
    return adminRequest<{ token: string; admin: AdminProfileDTO }>('/api/admin/auth/setup', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  loginAdmin(identifier: string, passcode: string) {
    return adminRequest<{ token: string; admin: AdminProfileDTO }>('/api/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, passcode }),
    });
  },

  getAdminOverview(adminToken?: string | null) {
    return adminRequest<AdminDashboardDTO>('/api/admin/overview', {}, adminToken);
  },

  closeAdminRoom(roomId: string, adminToken?: string | null) {
    return adminRequest<{ closed: boolean }>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}/close`,
      { method: 'POST' },
      adminToken,
    );
  },

  deleteAdminRoom(roomId: string, adminToken?: string | null) {
    return adminRequest<{ deleted: boolean }>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}`,
      { method: 'DELETE' },
      adminToken,
    );
  },

  getAdminRoomDetail(roomId: string, adminToken?: string | null) {
    return adminRequest<AdminRoomDetailDTO>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}`,
      {},
      adminToken,
    );
  },

  enterAdminRoom(roomId: string, adminToken?: string | null) {
    return adminRequest<{ user: UserDTO; token: string; roomId: string }>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}/enter`,
      { method: 'POST' },
      adminToken,
    );
  },

  removeAdminRoomParticipant(roomId: string, userId: string, adminToken?: string | null) {
    return adminRequest<{ removed: boolean; newOwnerId?: string }>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}/participants/${encodeURIComponent(userId)}/remove`,
      { method: 'POST' },
      adminToken,
    );
  },

  promoteAdminRoomHost(roomId: string, userId: string, adminToken?: string | null) {
    return adminRequest<{ room: RoomDTO }>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}/participants/${encodeURIComponent(userId)}/make-host`,
      { method: 'POST' },
      adminToken,
    );
  },

  updateAdminRoomSettings(
    roomId: string,
    settings: Partial<{
      name: string;
      privacy: RoomPrivacy;
      queueMode: QueueMode;
      voteSkipThreshold: number;
      maxParticipants: number;
      allowParticipantControl: boolean;
      allowParticipantQueue: boolean;
    }>,
    adminToken?: string | null,
  ) {
    return adminRequest<{ room: RoomDTO }>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}/settings`,
      {
        method: 'PATCH',
        body: JSON.stringify(settings),
      },
      adminToken,
    );
  },

  controlAdminRoomPlayback(
    roomId: string,
    action: 'play' | 'pause' | 'skip' | 'previous',
    adminToken?: string | null,
  ) {
    return adminRequest<{ ok: boolean }>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}/playback`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
      adminToken,
    );
  },

  removeAdminQueueItem(roomId: string, queueItemId: string, adminToken?: string | null) {
    return adminRequest<{ removed: boolean }>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}/queue/${encodeURIComponent(queueItemId)}`,
      { method: 'DELETE' },
      adminToken,
    );
  },

  deleteAdminChatMessage(roomId: string, messageId: string, adminToken?: string | null) {
    return adminRequest<{ deleted: boolean }>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}/messages/${encodeURIComponent(messageId)}`,
      { method: 'DELETE' },
      adminToken,
    );
  },

  announceInAdminRoom(roomId: string, message: string, adminToken?: string | null) {
    return adminRequest<{ message: ChatMessageDTO }>(
      `/api/admin/rooms/${encodeURIComponent(roomId)}/announce`,
      {
        method: 'POST',
        body: JSON.stringify({ message }),
      },
      adminToken,
    );
  },
};
