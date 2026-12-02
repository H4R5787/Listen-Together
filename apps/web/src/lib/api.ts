import type {
  MusicSearchResult,
  QueueItemDTO,
  RoomDTO,
  RoomParticipantDTO,
  RoomPrivacy,
  RoomSnapshotDTO,
  QueueMode,
  UserDTO,
} from '@listen-together/shared';
import { useAuthStore } from '../stores/authStore';

const API_BASE = import.meta.env.VITE_API_URL ?? '';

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

export const api = {
  createGuestSession(displayName: string, avatarUrl?: string | null) {
    return request<{ user: UserDTO; token: string }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ displayName, avatarUrl }),
    });
  },

  getMe() {
    return request<{ user: UserDTO }>('/api/auth/me');
  },

  createRoom(input: {
    name: string;
    privacy: RoomPrivacy;
    queueMode: QueueMode;
    voteSkipThreshold: number;
    allowParticipantControl: boolean;
    allowParticipantQueue: boolean;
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
};
