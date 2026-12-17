import type { PlayerAdapter, PlayerCallbacks, PlayerPlaybackStatus } from './playerAdapter';

interface YTPlayerInstance {
  loadVideoById(opts: { videoId: string; startSeconds?: number }): void;
  cueVideoById(opts: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  getCurrentTime(): number;
  getDuration(): number;
  getPlaybackRate(): number;
  setPlaybackRate(rate: number): void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  getPlayerState(): number;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: () => void;
        onStateChange?: (event: { data: number }) => void;
        onError?: (event: { data: number }) => void;
      };
    },
  ) => YTPlayerInstance;
  PlayerState: {
    UNSTARTED: -1;
    ENDED: 0;
    PLAYING: 1;
    PAUSED: 2;
    BUFFERING: 3;
    CUED: 5;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null;

export function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existing = document.querySelector('script[src*="youtube.com/iframe_api"]');
    const previousReady = window.onYouTubeIframeAPIReady;

    window.onYouTubeIframeAPIReady = () => {
      if (previousReady) previousReady();
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        reject(new Error('YouTube IFrame API failed to initialize'));
      }
    };

    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        ytApiPromise = null;
        reject(new Error('Failed to load YouTube IFrame API script'));
      };
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export function mapYouTubeError(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid YouTube video ID or playback parameter.';
    case 5:
      return 'HTML5 player error — this track could not be played in your browser.';
    case 100:
      return 'This video was removed or marked private on YouTube.';
    case 101:
    case 150:
      return 'The copyright holder or uploader has disabled embedded playback for this video.';
    default:
      return `YouTube playback error (code ${code}).`;
  }
}

function mapYTState(state: number): PlayerPlaybackStatus {
  switch (state) {
    case 0:
      return 'ENDED';
    case 1:
      return 'PLAYING';
    case 2:
      return 'PAUSED';
    case 3:
      return 'BUFFERING';
    case 5:
      return 'CUED';
    default:
      return 'UNSTARTED';
  }
}

export class YouTubePlayerAdapter implements PlayerAdapter {
  public readonly supportsFinePlaybackRate = false;
  private player: YTPlayerInstance | null = null;
  private ready = false;
  private currentVideoId: string | null = null;
  private pendingLoad: { videoId: string; startSeconds: number; autoPlay: boolean } | null = null;
  private autoplayTimer: number | null = null;
  private destroyed = false;

  constructor(
    container: HTMLElement,
    private readonly callbacks: PlayerCallbacks,
  ) {
    void this.init(container);
  }

  private async init(container: HTMLElement): Promise<void> {
    try {
      const YT = await loadYouTubeIframeApi();
      if (this.destroyed) return;

      this.player = new YT.Player(container, {
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 0,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: () => {
            if (this.destroyed) return;
            this.ready = true;
            if (this.pendingLoad) {
              const { videoId, startSeconds, autoPlay } = this.pendingLoad;
              this.pendingLoad = null;
              this.loadTrack(videoId, startSeconds, autoPlay);
            }
            this.callbacks.onReady?.();
          },
          onStateChange: (event) => {
            if (this.destroyed) return;
            const status = mapYTState(event.data);
            if (status === 'PLAYING' || status === 'BUFFERING') {
              this.clearAutoplayTimer();
            }
            this.callbacks.onStateChange?.(status);
          },
          onError: (event) => {
            if (this.destroyed) return;
            this.clearAutoplayTimer();
            this.callbacks.onError?.(event.data, mapYouTubeError(event.data));
          },
        },
      });
    } catch (err) {
      this.callbacks.onError?.(-1, err instanceof Error ? err.message : 'Failed to initialize YouTube player');
    }
  }

  loadTrack(providerTrackId: string, startSeconds: number, autoPlay: boolean): void {
    if (!this.ready || !this.player) {
      this.pendingLoad = { videoId: providerTrackId, startSeconds, autoPlay };
      return;
    }

    this.currentVideoId = providerTrackId;
    if (autoPlay) {
      this.player.loadVideoById({ videoId: providerTrackId, startSeconds: Math.max(0, startSeconds) });
      this.scheduleAutoplayCheck();
    } else {
      this.player.cueVideoById({ videoId: providerTrackId, startSeconds: Math.max(0, startSeconds) });
    }
  }

  play(): void {
    if (!this.ready || !this.player) {
      if (this.pendingLoad) {
        this.pendingLoad.autoPlay = true;
      }
      return;
    }
    this.player.playVideo();
    this.scheduleAutoplayCheck();
  }

  pause(): void {
    this.clearAutoplayTimer();
    if (!this.ready || !this.player) {
      if (this.pendingLoad) {
        this.pendingLoad.autoPlay = false;
      }
      return;
    }
    this.player.pauseVideo();
  }

  seekTo(seconds: number): void {
    if (!this.ready || !this.player || !this.currentVideoId) {
      if (this.pendingLoad) {
        this.pendingLoad.startSeconds = Math.max(0, seconds);
      }
      return;
    }
    this.player.seekTo(Math.max(0, seconds), true);
  }

  getCurrentTimeSeconds(): number {
    if (!this.ready || !this.player) return 0;
    try {
      return this.player.getCurrentTime() || 0;
    } catch {
      return 0;
    }
  }

  getDurationSeconds(): number {
    if (!this.ready || !this.player) return 0;
    try {
      return this.player.getDuration() || 0;
    } catch {
      return 0;
    }
  }

  getPlaybackRate(): number {
    if (!this.ready || !this.player) return 1;
    try {
      return this.player.getPlaybackRate() || 1;
    } catch {
      return 1;
    }
  }

  setPlaybackRate(rate: number): void {
    if (!this.ready || !this.player) return;
    try {
      this.player.setPlaybackRate(rate);
    } catch {
      // Ignore unsupported playback rates on restricted videos.
    }
  }

  setVolume(volume: number): void {
    if (!this.ready || !this.player) return;
    this.player.setVolume(Math.max(0, Math.min(100, volume)));
  }

  mute(): void {
    if (!this.ready || !this.player) return;
    this.player.mute();
  }

  unMute(): void {
    if (!this.ready || !this.player) return;
    this.player.unMute();
  }

  getStatus(): PlayerPlaybackStatus {
    if (!this.ready || !this.player) return 'UNSTARTED';
    try {
      return mapYTState(this.player.getPlayerState());
    } catch {
      return 'UNSTARTED';
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.clearAutoplayTimer();
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // Ignore teardown errors if DOM already unmounted.
      }
      this.player = null;
    }
  }

  private scheduleAutoplayCheck(): void {
    this.clearAutoplayTimer();
    this.autoplayTimer = window.setTimeout(() => {
      const status = this.getStatus();
      if (status === 'UNSTARTED' || status === 'CUED' || status === 'PAUSED') {
        this.callbacks.onAutoplayBlocked?.();
      }
    }, 1100);
  }

  private clearAutoplayTimer(): void {
    if (this.autoplayTimer !== null) {
      window.clearTimeout(this.autoplayTimer);
      this.autoplayTimer = null;
    }
  }
}
