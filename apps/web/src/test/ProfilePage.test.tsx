import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RoomDTO, SavedPlaylistDTO } from '@listen-together/shared';
import { SearchAndQueuePanel } from '../components/room/SearchAndQueuePanel';
import { ProfilePage } from '../pages/ProfilePage';
import { useAuthStore } from '../stores/authStore';
import { useFirebaseAuthStore } from '../stores/firebaseAuthStore';

const mockListPlaylists = vi.fn();
const mockCreatePlaylist = vi.fn();
const mockUpdatePlaylist = vi.fn();
const mockDeletePlaylist = vi.fn();
const mockAddTrackToPlaylist = vi.fn();
const mockRemoveTrackFromPlaylist = vi.fn();
const mockSearchMusic = vi.fn();
const mockGetMusicStatus = vi.fn();

vi.mock('../lib/api', () => ({
  api: {
    listPlaylists: (...args: unknown[]) => mockListPlaylists(...args),
    createPlaylist: (...args: unknown[]) => mockCreatePlaylist(...args),
    updatePlaylist: (...args: unknown[]) => mockUpdatePlaylist(...args),
    deletePlaylist: (...args: unknown[]) => mockDeletePlaylist(...args),
    addTrackToPlaylist: (...args: unknown[]) => mockAddTrackToPlaylist(...args),
    removeTrackFromPlaylist: (...args: unknown[]) => mockRemoveTrackFromPlaylist(...args),
    searchMusic: (...args: unknown[]) => mockSearchMusic(...args),
    getMusicStatus: (...args: unknown[]) => mockGetMusicStatus(...args),
  },
}));

vi.mock('../lib/firebase', () => ({
  auth: { currentUser: null },
  signOutFirebase: vi.fn().mockResolvedValue(undefined),
  subscribeToFirebaseAuth: () => () => undefined,
}));

const SAMPLE_ROOM: RoomDTO = {
  id: 'room-1',
  name: 'Chill Room',
  ownerId: 'user-1',
  inviteCode: 'ABCDE-FGHIJ',
  privacy: 'PRIVATE',
  queueMode: 'FCFS',
  voteSkipThreshold: 60,
  maxParticipants: 10,
  allowParticipantControl: true,
  allowParticipantQueue: true,
  isClosed: false,
  createdAt: new Date().toISOString(),
};

describe('Profile Playlists & Guest Isolation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAuthStore.getState().clearSession();
    useFirebaseAuthStore.getState().setFirebaseUser(null);
    mockGetMusicStatus.mockResolvedValue({
      provider: 'YOUTUBE',
      searchConfigured: true,
      urlResolveSupported: true,
    });
  });

  it('blocks guest listeners from profile playlist storage', () => {
    useAuthStore.getState().setSession(
      {
        id: 'guest-1',
        displayName: 'Guest Maya',
        avatarUrl: null,
        isGuest: true,
        createdAt: new Date().toISOString(),
      },
      'guest-token',
    );
    useFirebaseAuthStore.getState().setFirebaseUser(null);

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    expect(screen.getByText('Account Required for Saved Playlists')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Sign In or Create Account/i })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(mockListPlaylists).not.toHaveBeenCalled();
  });

  it('lets registered account holders create, populate, and delete playlists in their profile', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'acc-1',
        displayName: 'Harsh',
        avatarUrl: null,
        isGuest: false,
        createdAt: new Date().toISOString(),
      },
      'account-token',
    );
    useFirebaseAuthStore.getState().setFirebaseUser({
      uid: 'fb-uid-1',
      email: 'harsh@example.com',
    });

    const initialPlaylist: SavedPlaylistDTO = {
      id: 'pl-1',
      ownerId: 'acc-1',
      name: 'Morning Focus',
      description: 'Calm instrumentals',
      trackCount: 0,
      tracks: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    mockListPlaylists.mockResolvedValue({ playlists: [] });
    mockCreatePlaylist.mockResolvedValue({ playlist: initialPlaylist });
    mockSearchMusic.mockResolvedValue({
      results: [
        {
          provider: 'YOUTUBE',
          providerTrackId: 'jfKfPfyJRdk',
          title: 'Lofi Hip Hop Radio',
          artist: 'Lofi Girl',
          artworkUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
          durationMs: 180000,
          isEmbeddable: true,
        },
      ],
    });
    mockAddTrackToPlaylist.mockResolvedValue({
      addedCount: 1,
      playlist: {
        ...initialPlaylist,
        trackCount: 1,
        tracks: [
          {
            id: 'item-1',
            playlistId: 'pl-1',
            position: 1,
            addedAt: new Date().toISOString(),
            track: {
              id: 'tr-1',
              provider: 'YOUTUBE',
              providerTrackId: 'jfKfPfyJRdk',
              title: 'Lofi Hip Hop Radio',
              artist: 'Lofi Girl',
              artworkUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
              durationMs: 180000,
              isEmbeddable: true,
            },
          },
        ],
      },
    });
    mockDeletePlaylist.mockResolvedValue({ deleted: true });

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    expect(await screen.findByText(/Your Saved Playlists/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Playlist Name'), {
      target: { value: 'Morning Focus' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Playlist/i }));

    await waitFor(() => {
      expect(mockCreatePlaylist).toHaveBeenCalledWith({
        name: 'Morning Focus',
        description: null,
      });
    });

    expect(await screen.findByRole('heading', { name: 'Morning Focus' })).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Search music or paste a YouTube URL/i), {
      target: { value: 'lofi' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('Lofi Hip Hop Radio')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Add$/i }));

    await waitFor(() => {
      expect(mockAddTrackToPlaylist).toHaveBeenCalledWith(
        'pl-1',
        expect.objectContaining({ providerTrackId: 'jfKfPfyJRdk' }),
      );
    });

    expect(await screen.findByRole('button', { name: /Play in New Room/i })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete Morning Focus' }));
    await waitFor(() => {
      expect(mockDeletePlaylist).toHaveBeenCalledWith('pl-1');
    });
  });

  it('hides saved playlist controls for guest listeners inside a room and shows them for account users', () => {
    const { rerender } = render(
      <SearchAndQueuePanel
        room={SAMPLE_ROOM}
        role="HOST"
        currentUserId="user-1"
        queue={[]}
        canUseAccountPlaylists={false}
        onAddTrack={vi.fn().mockResolvedValue(true)}
        onRemoveItem={vi.fn()}
        onReorderItem={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: /My Playlists/i })).not.toBeInTheDocument();

    rerender(
      <SearchAndQueuePanel
        room={SAMPLE_ROOM}
        role="HOST"
        currentUserId="user-1"
        queue={[]}
        canUseAccountPlaylists={true}
        onAddTrack={vi.fn().mockResolvedValue(true)}
        onRemoveItem={vi.fn()}
        onReorderItem={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: /My Playlists/i })).toBeInTheDocument();
  });
});
