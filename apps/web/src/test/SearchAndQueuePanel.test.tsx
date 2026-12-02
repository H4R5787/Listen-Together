import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { QueueItemDTO, RoomDTO } from '@listen-together/shared';
import { SearchAndQueuePanel } from '../components/room/SearchAndQueuePanel';
import { api } from '../lib/api';

const room: RoomDTO = {
  id: 'room-1',
  name: 'Chill Room',
  ownerId: 'host-1',
  inviteCode: 'ABCDE12345',
  privacy: 'PRIVATE',
  queueMode: 'FCFS',
  voteSkipThreshold: 60,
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
});
