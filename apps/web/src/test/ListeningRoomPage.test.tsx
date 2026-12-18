import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { MusicSearchResult, RoomSnapshotDTO } from '@listen-together/shared';
import { ListeningRoomPage } from '../pages/ListeningRoomPage';
import { useAuthStore } from '../stores/authStore';
import { useRoomStore } from '../stores/roomStore';

const mockJoinRoomById = vi.fn();
const mockAddTrack = vi.fn();

let mockLocationState: unknown = null;

function LocationObserver() {
  const location = useLocation();
  mockLocationState = location.state;
  return null;
}

vi.mock('../lib/api', () => {
  class MockApiError extends Error {
    status: number;
    code: string;
    constructor(status: number, code: string, message: string) {
      super(message);
      this.status = status;
      this.code = code;
    }
  }
  return {
    ApiError: MockApiError,
    api: {
      joinRoomById: (...args: unknown[]) => mockJoinRoomById(...args),
      leaveRoom: vi.fn().mockResolvedValue({ ok: true }),
      resolveMusicUrl: vi.fn(),
    },
  };
});

vi.mock('../hooks/useRoomSocket', () => ({
  useRoomSocket: () => ({
    socket: null,
    isConnected: true,
    getEstimatedServerNow: () => Date.now(),
    play: vi.fn(),
    pause: vi.fn(),
    seek: vi.fn(),
    skip: vi.fn(),
    previous: vi.fn(),
    replay: vi.fn(),
    notifyTrackEnded: vi.fn(),
    addTrack: (...args: unknown[]) => mockAddTrack(...args),
    removeQueueItem: vi.fn(),
    reorderQueueItem: vi.fn(),
    voteSkip: vi.fn(),
    sendChat: vi.fn(),
    sendSticker: vi.fn(),
    sendReaction: vi.fn(),
    requestSync: vi.fn(),
    leaveRoomSocket: vi.fn(),
  }),
}));

vi.mock('../components/room/YouTubePlayerView', () => ({
  YouTubePlayerView: () => <div data-testid="mock-player" />,
}));

const TRACKS: MusicSearchResult[] = [
  {
    provider: 'YOUTUBE',
    providerTrackId: 'track-aaa',
    title: 'Song One',
    artist: 'Artist A',
    artworkUrl: null,
    durationMs: 180_000,
    isEmbeddable: true,
  },
  {
    provider: 'YOUTUBE',
    providerTrackId: 'track-bbb',
    title: 'Song Two',
    artist: 'Artist B',
    artworkUrl: null,
    durationMs: 200_000,
    isEmbeddable: true,
  },
];

function makeSnapshot(withTracks: boolean): RoomSnapshotDTO {
  return {
    room: {
      id: 'room-reload-test',
      name: 'Playlist Room',
      ownerId: 'user-1',
      inviteCode: 'TEST1-CODE2',
      privacy: 'PRIVATE',
      queueMode: 'FCFS',
      voteSkipThreshold: 60,
      maxParticipants: 10,
      allowParticipantControl: true,
      allowParticipantQueue: true,
      isClosed: false,
      createdAt: new Date().toISOString(),
    },
    participants: [
      {
        id: 'p-1',
        userId: 'user-1',
        displayName: 'Harsh',
        avatarUrl: null,
        role: 'HOST',
        isConnected: true,
        joinedAt: new Date().toISOString(),
        lastSeenAt: new Date().toISOString(),
      },
    ],
    playback: {
      roomId: 'room-reload-test',
      currentTrackId: withTracks ? 'tr-1' : null,
      currentTrack: withTracks
        ? {
            id: 'tr-1',
            provider: 'YOUTUBE',
            providerTrackId: 'track-aaa',
            title: 'Song One',
            artist: 'Artist A',
            artworkUrl: null,
            durationMs: 180_000,
            isEmbeddable: true,
          }
        : null,
      isPlaying: withTracks,
      positionMs: 0,
      startedAtServerTime: 1_000_000,
      durationMs: withTracks ? 180_000 : null,
      stateVersion: 1,
      updatedAt: 1_000_000,
      serverNow: 1_000_000,
    },
    queue: withTracks
      ? [
          {
            id: 'q-2',
            roomId: 'room-reload-test',
            track: {
              id: 'tr-2',
              provider: 'YOUTUBE',
              providerTrackId: 'track-bbb',
              title: 'Song Two',
              artist: 'Artist B',
              artworkUrl: null,
              durationMs: 200_000,
              isEmbeddable: true,
            },
            addedById: 'user-1',
            addedByName: 'Harsh',
            position: 0,
            createdAt: new Date().toISOString(),
          },
        ]
      : [],
    playedTracks: [],
    voteSkip: {
      trackId: withTracks ? 'tr-1' : null,
      stateVersion: 1,
      voterIds: [],
      voteCount: 0,
      requiredVotes: 1,
      thresholdPercent: 60,
    },
    recentMessages: [],
  };
}

describe('ListeningRoomPage initial playlist seeding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    mockLocationState = null;
    useRoomStore.getState().resetRoom();
    useAuthStore.getState().setSession(
      {
        id: 'user-1',
        displayName: 'Harsh',
        avatarUrl: null,
        isGuest: false,
        createdAt: new Date().toISOString(),
      },
      'tok-1',
    );
    mockJoinRoomById.mockResolvedValue({ ok: true });
    mockAddTrack.mockResolvedValue(true);
  });

  it('queues initialTracks once on first room load and never duplicates on reload', async () => {
    useRoomStore.getState().applySnapshot(makeSnapshot(false));
    useRoomStore.getState().setConnectionStatus('connected');

    const { unmount } = render(
      <MemoryRouter
        initialEntries={[{ pathname: '/room/room-reload-test', state: { initialTracks: TRACKS } }]}
      >
        <LocationObserver />
        <Routes>
          <Route path="/room/:roomId" element={<ListeningRoomPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(mockAddTrack).toHaveBeenCalledTimes(2));
    expect(mockLocationState).toBeNull();

    // Simulate a page reload / remount even if router state were somehow preserved and room already has tracks
    unmount();
    mockAddTrack.mockClear();
    useRoomStore.getState().applySnapshot(makeSnapshot(true));
    useRoomStore.getState().setConnectionStatus('connected');

    render(
      <MemoryRouter
        initialEntries={[{ pathname: '/room/room-reload-test', state: { initialTracks: TRACKS } }]}
      >
        <LocationObserver />
        <Routes>
          <Route path="/room/:roomId" element={<ListeningRoomPage />} />
        </Routes>
      </MemoryRouter>,
    );

    await waitFor(() => expect(mockJoinRoomById).toHaveBeenCalledTimes(2));
    expect(mockAddTrack).not.toHaveBeenCalled();
  });

  it('immediately restricts participant playback and queue controls when room transitions to HOST_ONLY', async () => {
    const baseSnapshot = makeSnapshot(true);
    const participantUserId = 'listener-2';
    useAuthStore.getState().setSession(
      {
        id: participantUserId,
        displayName: 'Bob Listener',
        avatarUrl: null,
        isGuest: true,
        createdAt: new Date().toISOString(),
      },
      'tok-bob',
    );

    const participantSnapshot: RoomSnapshotDTO = {
      ...baseSnapshot,
      participants: [
        ...baseSnapshot.participants,
        {
          id: 'p-2',
          userId: participantUserId,
          displayName: 'Bob Listener',
          avatarUrl: null,
          role: 'PARTICIPANT',
          isConnected: true,
          joinedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
        },
      ],
    };

    useRoomStore.getState().applySnapshot(participantSnapshot);
    useRoomStore.getState().setConnectionStatus('connected');

    render(
      <MemoryRouter initialEntries={['/room/room-reload-test']}>
        <Routes>
          <Route path="/room/:roomId" element={<ListeningRoomPage />} />
        </Routes>
      </MemoryRouter>,
    );

    // Initially EVERYONE mode -> Pause and Upload/My Queue controls enabled
    expect(await screen.findByRole('button', { name: 'Pause' })).toBeEnabled();
    expect(screen.getByRole('button', { name: /Upload MP3 \/ MP4/i })).toBeEnabled();

    // Live socket update flips room to HOST_ONLY
    act(() => {
      useRoomStore.getState().setRoom({
        ...participantSnapshot.room,
        queueMode: 'HOST_ONLY',
        allowParticipantControl: false,
        allowParticipantQueue: false,
      });
    });

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Skip track' })).toBeDisabled();
      expect(screen.getByLabelText('Seek playback position')).toBeDisabled();
      expect(screen.queryByRole('button', { name: /Upload MP3 \/ MP4/i })).not.toBeInTheDocument();
    });
  });
});
