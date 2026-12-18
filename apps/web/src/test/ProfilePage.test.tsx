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
const mockAddTracksToPlaylist = vi.fn();
const mockRemoveTrackFromPlaylist = vi.fn();
const mockSearchMusic = vi.fn();
const mockSuggestMusicKeywords = vi.fn();
const mockResolveMusicUrl = vi.fn();
const mockUploadPlaylistMedia = vi.fn();
const mockGetMusicStatus = vi.fn();

vi.mock('../lib/api', () => ({
  api: {
    listPlaylists: (...args: unknown[]) => mockListPlaylists(...args),
    createPlaylist: (...args: unknown[]) => mockCreatePlaylist(...args),
    updatePlaylist: (...args: unknown[]) => mockUpdatePlaylist(...args),
    deletePlaylist: (...args: unknown[]) => mockDeletePlaylist(...args),
    addTrackToPlaylist: (...args: unknown[]) => mockAddTrackToPlaylist(...args),
    addTracksToPlaylist: (...args: unknown[]) => mockAddTracksToPlaylist(...args),
    removeTrackFromPlaylist: (...args: unknown[]) => mockRemoveTrackFromPlaylist(...args),
    searchMusic: (...args: unknown[]) => mockSearchMusic(...args),
    suggestMusicKeywords: (...args: unknown[]) => mockSuggestMusicKeywords(...args),
    resolveMusicUrl: (...args: unknown[]) => mockResolveMusicUrl(...args),
    uploadPlaylistMedia: (...args: unknown[]) => mockUploadPlaylistMedia(...args),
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
    mockSuggestMusicKeywords.mockResolvedValue({ suggestions: [] });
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

  it('shows room-style search with keyword suggestions and MP3/MP4 upload immediately even before any playlist exists', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'acc-2',
        displayName: 'Harsh',
        avatarUrl: null,
        isGuest: false,
        createdAt: new Date().toISOString(),
      },
      'account-token',
    );
    useFirebaseAuthStore.getState().setFirebaseUser({
      uid: 'fb-uid-2',
      email: 'harsh2@example.com',
    });

    mockListPlaylists.mockResolvedValue({ playlists: [] });
    mockSuggestMusicKeywords.mockResolvedValue({
      suggestions: ['sunset lofi beats', 'sunset chill mix'],
    });
    mockSearchMusic.mockResolvedValue({
      results: [
        {
          provider: 'YOUTUBE',
          providerTrackId: '9bZkp7q19f0',
          title: 'Sunset Beats Live',
          artist: 'Chill Studio',
          artworkUrl: 'https://i.ytimg.com/vi/9bZkp7q19f0/hqdefault.jpg',
          durationMs: 210000,
          isEmbeddable: true,
        },
      ],
    });

    const uploadedMp3Track = {
      provider: 'UPLOAD' as const,
      providerTrackId: '22222222-2222-4222-8222-222222222222.mp3',
      title: 'roadtrip-song',
      artist: 'Uploaded by Harsh (MP3)',
      artworkUrl: null,
      durationMs: 120000,
      isEmbeddable: true,
    };

    const createdPlaylist: SavedPlaylistDTO = {
      id: 'pl-auto',
      ownerId: 'acc-2',
      name: 'Roadtrip Jams',
      description: null,
      trackCount: 1,
      tracks: [
        {
          id: 'item-yt',
          playlistId: 'pl-auto',
          position: 1,
          addedAt: new Date().toISOString(),
          track: {
            id: 'tr-yt',
            provider: 'YOUTUBE',
            providerTrackId: '9bZkp7q19f0',
            title: 'Sunset Beats Live',
            artist: 'Chill Studio',
            artworkUrl: 'https://i.ytimg.com/vi/9bZkp7q19f0/hqdefault.jpg',
            durationMs: 210000,
            isEmbeddable: true,
          },
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    mockCreatePlaylist.mockResolvedValue({ playlist: createdPlaylist });
    mockUploadPlaylistMedia.mockResolvedValue({
      track: uploadedMp3Track,
      media: {
        fileId: uploadedMp3Track.providerTrackId,
        kind: 'audio',
        mimeType: 'audio/mpeg',
        sizeBytes: 1024,
      },
    });
    mockAddTrackToPlaylist.mockResolvedValue({
      addedCount: 1,
      playlist: {
        ...createdPlaylist,
        trackCount: 2,
        tracks: [
          ...createdPlaylist.tracks,
          {
            id: 'item-mp3',
            playlistId: 'pl-auto',
            position: 2,
            addedAt: new Date().toISOString(),
            track: {
              id: 'tr-mp3',
              ...uploadedMp3Track,
            },
          },
        ],
      },
    });

    render(
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>,
    );

    // Search and Upload MP3/MP4 controls are immediately visible with 0 playlists
    const searchInput = await screen.findByPlaceholderText(/Search music or paste a YouTube URL/i);
    expect(screen.getByRole('button', { name: /Upload MP3 \/ MP4/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/New playlist name for added tracks/i), {
      target: { value: 'Roadtrip Jams' },
    });

    fireEvent.change(searchInput, { target: { value: 'sunset' } });
    expect(
      await screen.findByRole('listbox', { name: /Search keyword suggestions/i }),
    ).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: /sunset lofi beats/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('Sunset Beats Live')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create & Add/i }));
    await waitFor(() => {
      expect(mockCreatePlaylist).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Roadtrip Jams',
          tracks: [expect.objectContaining({ providerTrackId: '9bZkp7q19f0' })],
        }),
      );
    });

    // Now upload an MP3 file directly into the playlist
    const fileInput = screen.getByLabelText(/Upload MP3 or MP4 file/i) as HTMLInputElement;
    const mp3File = new File([new Uint8Array([0x49, 0x44, 0x33, 0x03])], 'roadtrip-song.mp3', {
      type: 'audio/mpeg',
    });
    fireEvent.change(fileInput, { target: { files: [mp3File] } });

    await waitFor(() => {
      expect(mockUploadPlaylistMedia).toHaveBeenCalledWith(mp3File, null);
    });
    await waitFor(() => {
      expect(mockAddTrackToPlaylist).toHaveBeenCalledWith('pl-auto', uploadedMp3Track);
    });
    expect(await screen.findByText('roadtrip-song')).toBeInTheDocument();
    expect(screen.getByText('MP3')).toBeInTheDocument();
  });
});
