import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackStateDTO } from '@listen-together/shared';
import { YouTubePlayerView } from '../components/room/YouTubePlayerView';
import { YouTubePlayerAdapter } from '../services/youtubePlayer';
import { useRoomStore } from '../stores/roomStore';

afterEach(() => {
  vi.restoreAllMocks();
  delete window.YT;
  useRoomStore.getState().resetRoom();
});

const playingPlayback: PlaybackStateDTO = {
  roomId: 'room-1',
  currentTrackId: 'track-1',
  currentTrack: {
    id: 'track-1',
    provider: 'YOUTUBE',
    providerTrackId: 'dQw4w9WgXcQ',
    title: 'Test Video',
    artist: 'Test Channel',
    artworkUrl: null,
    durationMs: 210_000,
    isEmbeddable: true,
  },
  isPlaying: true,
  positionMs: 12_000,
  startedAtServerTime: 1_000_000,
  durationMs: 210_000,
  stateVersion: 3,
  updatedAt: 1_000_000,
  serverNow: 1_000_000,
};

function installMockYouTubeNamespace() {
  const createdConfigs: Array<{ playerVars?: Record<string, string | number> }> = [];
  const loadVideoById = vi.fn();
  const cueVideoById = vi.fn();
  const playVideo = vi.fn();
  const pauseVideo = vi.fn();
  const seekTo = vi.fn();
  let triggerReady: (() => void) | undefined;

  window.YT = {
    PlayerState: {
      UNSTARTED: -1,
      ENDED: 0,
      PLAYING: 1,
      PAUSED: 2,
      BUFFERING: 3,
      CUED: 5,
    },
    Player: class MockYTPlayer {
      constructor(_el: HTMLElement | string, opts: { playerVars?: Record<string, string | number>; events?: { onReady?: () => void } }) {
        createdConfigs.push(opts);
        triggerReady = opts.events?.onReady;
      }
      loadVideoById = loadVideoById;
      cueVideoById = cueVideoById;
      playVideo = playVideo;
      pauseVideo = pauseVideo;
      seekTo = seekTo;
      getCurrentTime = () => 12;
      getDuration = () => 210;
      getPlaybackRate = () => 1;
      setPlaybackRate = vi.fn();
      setVolume = vi.fn();
      mute = vi.fn();
      unMute = vi.fn();
      getPlayerState = () => 1;
      destroy = vi.fn();
    } as unknown as NonNullable<typeof window.YT>['Player'],
  };

  return {
    createdConfigs,
    loadVideoById,
    cueVideoById,
    playVideo,
    pauseVideo,
    seekTo,
    triggerReady: () => triggerReady?.(),
  };
}

describe('YouTubePlayerAdapter', () => {
  it('configures clean playerVars without native controls and respects pause before onReady', async () => {
    const ytMock = installMockYouTubeNamespace();
    const mount = document.createElement('div');
    const adapter = new YouTubePlayerAdapter(mount, {});

    await waitFor(() => expect(ytMock.createdConfigs).toHaveLength(1));

    expect(ytMock.createdConfigs[0]?.playerVars).toMatchObject({
      controls: 0,
      disablekb: 1,
      fs: 0,
      iv_load_policy: 3,
      rel: 0,
    });

    adapter.loadTrack('dQw4w9WgXcQ', 5, true);
    adapter.pause();
    adapter.seekTo(25);
    ytMock.triggerReady();

    expect(ytMock.cueVideoById).toHaveBeenCalledWith({
      videoId: 'dQw4w9WgXcQ',
      startSeconds: 25,
    });
    expect(ytMock.loadVideoById).not.toHaveBeenCalled();

    adapter.destroy();
  });
});

describe('YouTubePlayerView', () => {
  it('shields YouTube iframe from pointer events and toggles synced play/pause on screen click', async () => {
    installMockYouTubeNamespace();
    const user = userEvent.setup();
    const onPlay = vi.fn();
    const onPause = vi.fn();

    const { container, rerender } = render(
      <YouTubePlayerView
        playback={playingPlayback}
        getEstimatedServerNow={() => 1_000_000}
        onTrackEnded={vi.fn()}
        onSkipUnavailable={vi.fn()}
        canSkip={true}
        canControl={true}
        onPlay={onPlay}
        onPause={onPause}
        onPlayerRef={vi.fn()}
      />,
    );

    const iframeWrapper = container.querySelector('.pointer-events-none');
    expect(iframeWrapper).toBeInTheDocument();

    const pauseOverlayBtn = screen.getByRole('button', { name: 'Pause video' });
    await user.click(pauseOverlayBtn);
    expect(onPause).toHaveBeenCalledTimes(1);

    rerender(
      <YouTubePlayerView
        playback={{ ...playingPlayback, isPlaying: false }}
        getEstimatedServerNow={() => 1_000_000}
        onTrackEnded={vi.fn()}
        onSkipUnavailable={vi.fn()}
        canSkip={true}
        canControl={true}
        onPlay={onPlay}
        onPause={onPause}
        onPlayerRef={vi.fn()}
      />,
    );

    const playOverlayBtn = screen.getByRole('button', { name: 'Play video' });
    await user.click(playOverlayBtn);
    expect(onPlay).toHaveBeenCalledTimes(1);
  });

  it('keeps screen shield non-clickable for listeners when canControl is false', async () => {
    installMockYouTubeNamespace();
    const user = userEvent.setup();
    const onPlay = vi.fn();
    const onPause = vi.fn();

    render(
      <YouTubePlayerView
        playback={playingPlayback}
        getEstimatedServerNow={() => 1_000_000}
        onTrackEnded={vi.fn()}
        onSkipUnavailable={vi.fn()}
        canSkip={false}
        canControl={false}
        onPlay={onPlay}
        onPause={onPause}
        onPlayerRef={vi.fn()}
      />,
    );

    const lockedOverlayBtn = screen.getByRole('button', { name: 'Synced room video' });
    expect(lockedOverlayBtn).toBeDisabled();
    await user.click(lockedOverlayBtn);
    expect(onPause).not.toHaveBeenCalled();
    expect(onPlay).not.toHaveBeenCalled();
  });
});
