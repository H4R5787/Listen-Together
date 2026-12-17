import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ChatPanel } from '../components/room/ChatPanel';
import { FloatingReactionsOverlay } from '../components/room/FloatingReactionsOverlay';
import { api } from '../lib/api';
import { useRoomStore } from '../stores/roomStore';

describe('Teams-style Chat Reactions & GIPHY Stickers', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useRoomStore.getState().resetRoom();
  });

  it('triggers onSendReaction exactly once per click without repeating', async () => {
    const user = userEvent.setup();
    const onSendReaction = vi.fn();

    render(
      <ChatPanel
        messages={[]}
        currentUserId="user-1"
        onSendMessage={vi.fn().mockResolvedValue(true)}
        onSendReaction={onSendReaction}
      />,
    );

    const wowButton = screen.getByRole('button', { name: 'React with 😮' });
    await user.click(wowButton);
    expect(onSendReaction).toHaveBeenCalledTimes(1);
    expect(onSendReaction).toHaveBeenLastCalledWith('😮');

    await user.click(wowButton);
    expect(onSendReaction).toHaveBeenCalledTimes(2);
  });

  it('opens GIPHY sticker picker, searches, sends a sticker, and renders sticker messages', async () => {
    const user = userEvent.setup();
    const onSendSticker = vi.fn().mockResolvedValue(true);

    vi.spyOn(api, 'getTrendingStickers').mockResolvedValue({
      stickers: [
        {
          id: 'st-1',
          title: 'Dancing Bear',
          previewUrl: 'https://media0.giphy.com/media/st1/200_d.webp',
          url: 'https://media0.giphy.com/media/st1/200.webp',
        },
      ],
    });
    vi.spyOn(api, 'searchStickers').mockResolvedValue({
      stickers: [
        {
          id: 'st-2',
          title: 'Vibing Cat',
          previewUrl: 'https://media1.giphy.com/media/st2/200_d.webp',
          url: 'https://media1.giphy.com/media/st2/200.webp',
        },
      ],
    });

    render(
      <ChatPanel
        messages={[
          {
            id: 'm-1',
            roomId: 'room-1',
            senderId: 'user-2',
            senderName: 'Sam',
            senderAvatarUrl: null,
            message: '[sticker:st0|https://media2.giphy.com/media/st0/200.webp|Cool Wave]',
            type: 'TEXT',
            createdAt: '2026-12-17T00:00:00.000Z',
          },
        ]}
        currentUserId="user-1"
        onSendMessage={vi.fn().mockResolvedValue(true)}
        onSendSticker={onSendSticker}
        onSendReaction={vi.fn()}
      />,
    );

    expect(screen.getByRole('img', { name: 'Cool Wave' })).toHaveAttribute(
      'src',
      'https://media2.giphy.com/media/st0/200.webp',
    );

    await user.click(screen.getByRole('button', { name: 'Send sticker' }));
    expect(await screen.findByRole('button', { name: 'Send sticker Dancing Bear' })).toBeInTheDocument();

    const searchInput = screen.getByLabelText('Search GIPHY stickers');
    fireEvent.change(searchInput, { target: { value: 'cat' } });

    const catStickerBtn = await screen.findByRole('button', { name: 'Send sticker Vibing Cat' });
    await user.click(catStickerBtn);

    await waitFor(() => {
      expect(onSendSticker).toHaveBeenCalledWith({
        id: 'st-2',
        title: 'Vibing Cat',
        previewUrl: 'https://media1.giphy.com/media/st2/200_d.webp',
        url: 'https://media1.giphy.com/media/st2/200.webp',
      });
    });
  });

  it('adds one floating reaction per unique broadcast, deduplicates identical IDs, and removes on animation end', () => {
    const store = useRoomStore.getState();

    store.addReaction({
      id: 'rx-1',
      roomId: 'room-1',
      senderId: 'user-1',
      senderName: 'Rohan',
      emoji: '😮',
      createdAt: '2026-12-15T10:00:00.000Z',
    });

    // Duplicate broadcast ID should be ignored
    store.addReaction({
      id: 'rx-1',
      roomId: 'room-1',
      senderId: 'user-1',
      senderName: 'Rohan',
      emoji: '😮',
      createdAt: '2026-12-15T10:00:00.000Z',
    });

    // Second distinct click creates a second floating item
    store.addReaction({
      id: 'rx-2',
      roomId: 'room-1',
      senderId: 'user-1',
      senderName: 'Rohan',
      emoji: '😮',
      createdAt: '2026-12-15T10:00:01.000Z',
    });

    expect(useRoomStore.getState().floatingReactions).toHaveLength(2);

    render(<FloatingReactionsOverlay />);
    const renderedReactions = screen.getAllByRole('img', { name: /Rohan reacted 😮/i });
    expect(renderedReactions).toHaveLength(2);

    const firstReaction = renderedReactions[0];
    expect(firstReaction).toBeDefined();
    fireEvent.animationEnd(firstReaction!.parentElement!);
    expect(screen.getAllByRole('img', { name: /Rohan reacted 😮/i })).toHaveLength(1);

    fireEvent.animationEnd(
      screen.getByRole('img', { name: /Rohan reacted 😮/i }).parentElement!,
    );
    expect(screen.queryByRole('img', { name: /Rohan reacted 😮/i })).not.toBeInTheDocument();
  });
});
