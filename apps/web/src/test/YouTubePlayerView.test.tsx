import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PlaybackStateDTO } from '@listen-together/shared';
import { YouTubePlayerView } from '../components/room/YouTubePlayerView';
import { HtmlMediaPlayerAdapter } from '../services/htmlMediaPlayer';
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

function installMockYouTubeNamespace(options?: { initialPlayerState?: number; currentTimeSeconds?: number }) {
  const createdConfigs: Array<{ playerVars?: Record<string, string | number> }> = [];
  const loadVideoById = vi.fn();
  const cueVideoById = vi.fn();
  const playVideo = vi.fn();
  const pauseVideo = vi.fn();
  const seekTo = vi.fn();
  let triggerReady: (() => void) | undefined;
  let triggerStateChange: ((event: { data: number }) => void) | undefined;
  let playerState = options?.initialPlayerState ?? 1;
  let currentTime = options?.currentTimeSeconds ?? 12;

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
      constructor(
        _el: HTMLElement | string,
        opts: {
          playerVars?: Record<string, string | number>;
          events?: { onReady?: () => void; onStateChange?: (e: { data: number }) => void };
        },
      ) {
        createdConfigs.push(opts);
        triggerReady = opts.events?.onReady;
        triggerStateChange = opts.events?.onStateChange;
      }
      loadVideoById = loadVideoById;
      cueVideoById = cueVideoById;
      playVideo = playVideo;
      pauseVideo = pauseVideo;
      seekTo = seekTo;
      getCurrentTime = () => currentTime;
      getDuration = () => 210;
      getPlaybackRate = () => 1;
      setPlaybackRate = vi.fn();
      setVolume = vi.fn();
      mute = vi.fn();
      unMute = vi.fn();
      getPlayerState = () => playerState;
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
    setPlayerState: (next: number) => {
      playerState = next;
      triggerStateChange?.({ data: next });
    },
    setCurrentTime: (next: number) => {
      currentTime = next;
    },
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

  it('reports BUFFERING during startup transition grace and skips redundant small seeks', async () => {
    const ytMock = installMockYouTubeNamespace({ initialPlayerState: 5, currentTimeSeconds: 12 });
    const mount = document.createElement('div');
    const adapter = new YouTubePlayerAdapter(mount, {});

    await waitFor(() => expect(ytMock.createdConfigs).toHaveLength(1));
    ytMock.triggerReady();

    adapter.loadTrack('dQw4w9WgXcQ', 12, true);
    expect(adapter.getStatus()).toBe('BUFFERING');

    adapter.seekTo(12.25);
    expect(ytMock.seekTo).not.toHaveBeenCalled();

    adapter.seekTo(15.0);
    expect(ytMock.seekTo).toHaveBeenCalledWith(15.0, true);

    ytMock.setPlayerState(1);
    expect(adapter.getStatus()).toBe('PLAYING');

    adapter.destroy();
  });
});

describe('HtmlMediaPlayerAdapter', () => {
  it('reports BUFFERING while play is in-flight or seeking and suppresses small seeks', () => {
    const onStateChange = vi.fn();
    const adapter = new HtmlMediaPlayerAdapter({ onStateChange });

    const video = document.createElement('video');
    let currentTime = 10;
    let readyState = 4;
    let paused = true;
    let seeking = false;

    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get: () => currentTime,
      set: (val: number) => {
        currentTime = val;
      },
    });
    Object.defineProperty(video, 'readyState', {
      configurable: true,
      get: () => readyState,
    });
    Object.defineProperty(video, 'paused', {
      configurable: true,
      get: () => paused,
    });
    Object.defineProperty(video, 'seeking', {
      configurable: true,
      get: () => seeking,
    });
    video.load = vi.fn();
    video.pause = vi.fn(() => {
      paused = true;
    });
    const playMock = vi.fn(() => new Promise<void>(() => {}));
    video.play = playMock;

    adapter.attachElement(video);
    adapter.loadTrack('/api/media/stream.mp4', 10, true);
    expect(adapter.getStatus()).toBe('BUFFERING');

    video.dispatchEvent(new Event('loadedmetadata'));
    expect(playMock).toHaveBeenCalledTimes(1);
    expect(adapter.getStatus()).toBe('BUFFERING');

    // Calling play again while pending must not issue duplicate play() calls
    adapter.play();
    expect(playMock).toHaveBeenCalledTimes(1);

    // Seeking <= 0.35s should be suppressed
    adapter.seekTo(10.2);
    expect(currentTime).toBe(10);

    // Larger seek enters BUFFERING
    seeking = true;
    adapter.seekTo(18);
    expect(currentTime).toBe(18);
    expect(adapter.getStatus()).toBe('BUFFERING');

    readyState = 4;
    seeking = false;
    paused = false;
    video.dispatchEvent(new Event('playing'));
    expect(adapter.getStatus()).toBe('PLAYING');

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

  it('does not trigger seekTo on routine sync:response ticks with modest YouTube drift', async () => {
    const ytMock = installMockYouTubeNamespace({ initialPlayerState: 1, currentTimeSeconds: 12 });
    const { rerender } = render(
      <YouTubePlayerView
        playback={playingPlayback}
        getEstimatedServerNow={() => 1_000_000}
        onTrackEnded={vi.fn()}
        onSkipUnavailable={vi.fn()}
        canSkip={true}
        canControl={true}
        onPlay={vi.fn()}
        onPause={vi.fn()}
        onPlayerRef={vi.fn()}
      />,
    );

    await waitFor(() => expect(ytMock.createdConfigs).toHaveLength(1));
    ytMock.triggerReady();
    expect(ytMock.loadVideoById).toHaveBeenCalledTimes(1);
    ytMock.seekTo.mockClear();
    ytMock.playVideo.mockClear();

    // Routine sync tick with 450ms drift (no stateVersion/updatedAt change) must not seek/restart
    rerender(
      <YouTubePlayerView
        playback={{ ...playingPlayback, serverNow: 1_000_450 }}
        getEstimatedServerNow={() => 1_000_450}
        onTrackEnded={vi.fn()}
        onSkipUnavailable={vi.fn()}
        canSkip={true}
        canControl={true}
        onPlay={vi.fn()}
        onPause={vi.fn()}
        onPlayerRef={vi.fn()}
      />,
    );

    expect(ytMock.seekTo).not.toHaveBeenCalled();
    expect(ytMock.playVideo).not.toHaveBeenCalled();
  });
});
