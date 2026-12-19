import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QueueItemDTO, RoomDTO } from '@listen-together/shared';
import { SearchAndQueuePanel } from '../components/room/SearchAndQueuePanel';
import { api } from '../lib/api';

afterEach(() => {
  vi.restoreAllMocks();
});

const room: RoomDTO = {
  id: 'room-1',
  name: 'Chill Room',
  ownerId: 'host-1',
  inviteCode: 'ABCDE12345',
  privacy: 'PRIVATE',
  queueMode: 'FCFS',
  voteSkipThreshold: 60,
  maxParticipants: 10,
  allowParticipantControl: true,
  allowParticipantQueue: true,
  isClosed: false,
  createdAt: new Date().toISOString(),
};

const queueItems: QueueItemDTO[] = [
  {
    id: 'q-1',
    roomId: 'room-1',
    addedById: 'user-1',
    addedByName: 'Alice',
    position: 0,
    createdAt: new Date().toISOString(),
    track: {
      id: 't-1',
      provider: 'YOUTUBE',
      providerTrackId: 'dQw4w9WgXcQ',
      title: 'Queued Song A',
      artist: 'Artist A',
      artworkUrl: null,
      durationMs: 185_000,
      isEmbeddable: true,
    },
  },
];

describe('SearchAndQueuePanel', () => {
  it('renders queued tracks and triggers search + add', async () => {
    const user = userEvent.setup();
    const searchSpy = vi.spyOn(api, 'searchMusic').mockResolvedValue({
      results: [
        {
          provider: 'YOUTUBE',
          providerTrackId: '9bZkp7q19f0',
          title: 'Found Song B',
          artist: 'Artist B',
          artworkUrl: null,
          durationMs: 200_000,
          isEmbeddable: true,
        },
      ],
      providerStatus: {
        provider: 'YOUTUBE',
        searchConfigured: true,
        urlResolveSupported: true,
      },
    });

    const onAddTrack = vi.fn(async () => true);
    const onRemoveItem = vi.fn();

    render(
      <SearchAndQueuePanel
        room={room}
        role="PARTICIPANT"
        currentUserId="user-1"
        queue={queueItems}
        onAddTrack={onAddTrack}
        onRemoveItem={onRemoveItem}
        onReorderItem={vi.fn()}
      />,
    );

    expect(screen.getByText('Queued Song A')).toBeInTheDocument();
    expect(screen.getByText(/Added by Alice/i)).toBeInTheDocument();

    const searchInput = screen.getByLabelText(/Search music or paste YouTube URL/i);
    await user.type(searchInput, 'synthwave');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(searchSpy).toHaveBeenCalledWith('synthwave', 10);
    expect(await screen.findByText('Found Song B')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Add/i }));
    expect(onAddTrack).toHaveBeenCalledWith(
      expect.objectContaining({ providerTrackId: '9bZkp7q19f0', title: 'Found Song B' }),
    );

    await user.click(screen.getByRole('button', { name: 'Remove Queued Song A' }));
    expect(onRemoveItem).toHaveBeenCalledWith('q-1');
  });

  it('lets listeners search and suggest tracks in chat during HOST_ONLY mode without queue controls', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'searchMusic').mockResolvedValue({
      results: [
        {
          provider: 'YOUTUBE',
          providerTrackId: '9bZkp7q19f0',
          title: 'Suggested Song',
          artist: 'Artist B',
          artworkUrl: null,
          durationMs: 200_000,
          isEmbeddable: true,
        },
      ],
      providerStatus: {
        provider: 'YOUTUBE',
        searchConfigured: true,
        urlResolveSupported: true,
      },
    });

    const onSuggestTrack = vi.fn(async () => true);

    render(
      <SearchAndQueuePanel
        room={{ ...room, queueMode: 'HOST_ONLY' }}
        role="PARTICIPANT"
        currentUserId="user-1"
        queue={queueItems}
        onAddTrack={vi.fn(async () => true)}
        onSuggestTrack={onSuggestTrack}
        onRemoveItem={vi.fn()}
        onReorderItem={vi.fn()}
      />,
    );

    expect(screen.getByText('Host Only')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remove Queued Song A' })).not.toBeInTheDocument();

    const searchInput = screen.getByLabelText(/Search music or paste YouTube URL/i);
    await user.type(searchInput, 'suggested');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('Suggested Song')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Suggest/i }));

    expect(onSuggestTrack).toHaveBeenCalledWith(
      expect.objectContaining({ providerTrackId: '9bZkp7q19f0', title: 'Suggested Song' }),
    );
  });

  it('uploads an MP3/MP4 file and queues it for everyone when allowed', async () => {
    const user = userEvent.setup();
    const uploadedTrack = {
      provider: 'UPLOAD' as const,
      providerTrackId: '11111111-1111-4111-8111-111111111111.mp3',
      title: 'party-anthem',
      artist: 'Uploaded by Alice (MP3)',
      artworkUrl: null,
      durationMs: 90_000,
      isEmbeddable: true,
    };

    const uploadSpy = vi.spyOn(api, 'uploadRoomMedia').mockResolvedValue({
      track: uploadedTrack,
      media: {
        fileId: uploadedTrack.providerTrackId,
        kind: 'audio',
        mimeType: 'audio/mpeg',
        sizeBytes: 1024,
      },
    });
    const onAddTrack = vi.fn(async () => true);

    render(
      <SearchAndQueuePanel
        room={room}
        role="PARTICIPANT"
        currentUserId="user-1"
        queue={queueItems}
        onAddTrack={onAddTrack}
        onRemoveItem={vi.fn()}
        onReorderItem={vi.fn()}
      />,
    );

    const fileInput = screen.getByLabelText(/Upload MP3 or MP4 file/i) as HTMLInputElement;
    const mp3File = new File([new Uint8Array([0x49, 0x44, 0x33, 0x03])], 'party-anthem.mp3', {
      type: 'audio/mpeg',
    });

    await user.upload(fileInput, mp3File);

    expect(uploadSpy).toHaveBeenCalledWith('room-1', mp3File, null);
    expect(onAddTrack).toHaveBeenCalledWith(uploadedTrack);
  });

  it('shows live keyword autocomplete dropdown while typing and searches when a keyword is clicked', async () => {
    const user = userEvent.setup();
    const suggestSpy = vi.spyOn(api, 'suggestMusicKeywords').mockResolvedValue({
      suggestions: ['lofi hip hop beats', 'lofi chill study', 'lofi bollywood'],
    });
    const searchSpy = vi.spyOn(api, 'searchMusic').mockResolvedValue({
      results: [
        {
          provider: 'YOUTUBE',
          providerTrackId: 'jfKfPfyJRdk',
          title: 'lofi hip hop radio',
          artist: 'Lofi Girl',
          artworkUrl: null,
          durationMs: null,
          isEmbeddable: true,
        },
      ],
      providerStatus: {
        provider: 'YOUTUBE',
        searchConfigured: true,
        urlResolveSupported: true,
      },
    });

    render(
      <SearchAndQueuePanel
        room={room}
        role="PARTICIPANT"
        currentUserId="user-1"
        queue={queueItems}
        onAddTrack={vi.fn(async () => true)}
        onRemoveItem={vi.fn()}
        onReorderItem={vi.fn()}
      />,
    );

    const searchInput = screen.getByLabelText(/Search music or paste YouTube URL/i);
    await user.type(searchInput, 'lofi');

    const listbox = await screen.findByRole('listbox', { name: /Search keyword suggestions/i });
    expect(listbox).toBeInTheDocument();

    const option = await screen.findByRole('option', { name: /lofi bollywood/i });
    expect(suggestSpy).toHaveBeenCalledWith('lofi', 7);

    await user.click(option);

    expect(searchInput).toHaveValue('lofi bollywood');
    expect(searchSpy).toHaveBeenCalledWith('lofi bollywood', 10);
    expect(await screen.findByText(/Video Results \(1\)/i)).toBeInTheDocument();
    expect(screen.getByText('lofi hip hop radio')).toBeInTheDocument();
    expect(screen.queryByRole('listbox', { name: /Search keyword suggestions/i })).not.toBeInTheDocument();
  });

  it('shows keyword suggestions while typing partial queries without firing searchMusic until submitted', async () => {
    const user = userEvent.setup();
    vi.spyOn(api, 'suggestMusicKeywords').mockResolvedValue({
      suggestions: ['kalyani song', 'kalyani dance'],
    });
    const searchSpy = vi.spyOn(api, 'searchMusic').mockResolvedValue({
      results: [
        {
          provider: 'YOUTUBE',
          providerTrackId: 'abc123def45',
          title: 'Kalyani Song',
          artist: 'Artist K',
          artworkUrl: null,
          durationMs: 210_000,
          isEmbeddable: true,
        },
      ],
      providerStatus: {
        provider: 'YOUTUBE',
        searchConfigured: true,
        urlResolveSupported: true,
      },
    });

    render(
      <SearchAndQueuePanel
        room={room}
        role="PARTICIPANT"
        currentUserId="user-1"
        queue={queueItems}
        onAddTrack={vi.fn(async () => true)}
        onRemoveItem={vi.fn()}
        onReorderItem={vi.fn()}
      />,
    );

    const searchInput = screen.getByLabelText(/Search music or paste YouTube URL/i);
    await user.type(searchInput, 'kal');

    // Immediate keyword suggestions show without burning YouTube search quota
    expect(screen.getByRole('listbox', { name: /Search keyword suggestions/i })).toBeInTheDocument();
    expect(await screen.findByRole('option', { name: /kalyani song/i })).toBeInTheDocument();

    // Wait past the old debounce window to prove auto-search does NOT fire while typing
    await new Promise((r) => setTimeout(r, 550));
    expect(searchSpy).not.toHaveBeenCalled();

    // Explicit Search submit runs searchMusic once
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(searchSpy).toHaveBeenCalledTimes(1);
    expect(searchSpy).toHaveBeenCalledWith('kal', 10);
    expect(await screen.findByText(/Video Results \(1\)/i)).toBeInTheDocument();
  });
});




