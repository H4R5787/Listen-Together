import type { PlayerAdapter, PlayerCallbacks, PlayerPlaybackStatus } from './playerAdapter';

export class HtmlMediaPlayerAdapter implements PlayerAdapter {
  public readonly supportsFinePlaybackRate = true;
  private element: HTMLMediaElement | null = null;
  private currentSrc: string | null = null;
  private pendingSeekSeconds: number | null = null;
  private pendingAutoPlay = false;
  private status: PlayerPlaybackStatus = 'UNSTARTED';
  private destroyed = false;

  constructor(private readonly callbacks: PlayerCallbacks) {}

  attachElement(el: HTMLMediaElement | null): void {
    if (this.element === el) return;
    this.detachElement();
    this.element = el;
    if (!el) return;

    el.addEventListener('loadedmetadata', this.handleLoadedMetadata);
    el.addEventListener('canplay', this.handleCanPlay);
    el.addEventListener('playing', this.handlePlaying);
    el.addEventListener('pause', this.handlePause);
    el.addEventListener('waiting', this.handleWaiting);
    el.addEventListener('ended', this.handleEnded);
    el.addEventListener('error', this.handleError);
    this.callbacks.onReady?.();
  }

  private detachElement(): void {
    const el = this.element;
    if (!el) return;
    el.removeEventListener('loadedmetadata', this.handleLoadedMetadata);
    el.removeEventListener('canplay', this.handleCanPlay);
    el.removeEventListener('playing', this.handlePlaying);
    el.removeEventListener('pause', this.handlePause);
    el.removeEventListener('waiting', this.handleWaiting);
    el.removeEventListener('ended', this.handleEnded);
    el.removeEventListener('error', this.handleError);
    this.element = null;
  }

  private handleLoadedMetadata = (): void => {
    const el = this.element;
    if (!el || this.destroyed) return;
    if (this.pendingSeekSeconds !== null) {
      el.currentTime = Math.max(0, this.pendingSeekSeconds);
      this.pendingSeekSeconds = null;
    }
    this.status = el.paused ? 'CUED' : 'PLAYING';
    if (this.pendingAutoPlay) {
      this.pendingAutoPlay = false;
      this.play();
    }
  };

  private handleCanPlay = (): void => {
    if (this.destroyed) return;
    if (this.status === 'BUFFERING') {
      this.status = this.element?.paused ? 'PAUSED' : 'PLAYING';
      this.callbacks.onStateChange?.(this.status);
    }
  };

  private handlePlaying = (): void => {
    if (this.destroyed) return;
    this.status = 'PLAYING';
    this.callbacks.onStateChange?.('PLAYING');
  };

  private handlePause = (): void => {
    if (this.destroyed || this.element?.ended) return;
    this.status = 'PAUSED';
    this.callbacks.onStateChange?.('PAUSED');
  };

  private handleWaiting = (): void => {
    if (this.destroyed) return;
    this.status = 'BUFFERING';
    this.callbacks.onStateChange?.('BUFFERING');
  };

  private handleEnded = (): void => {
    if (this.destroyed) return;
    this.status = 'ENDED';
    this.callbacks.onStateChange?.('ENDED');
  };

  private handleError = (): void => {
    if (this.destroyed || !this.currentSrc) return;
    this.callbacks.onError?.(-1, 'Unable to play this uploaded media file in your browser.');
  };

  loadTrack(streamUrl: string, startSeconds: number, autoPlay: boolean): void {
    const el = this.element;
    this.currentSrc = streamUrl;
    this.pendingSeekSeconds = Math.max(0, startSeconds);
    this.pendingAutoPlay = autoPlay;

    if (!el) return;

    if (el.getAttribute('src') !== streamUrl) {
      this.status = 'UNSTARTED';
      el.src = streamUrl;
      el.load();
    } else {
      if (el.readyState >= 1) {
        el.currentTime = Math.max(0, startSeconds);
        this.pendingSeekSeconds = null;
      }
      if (autoPlay) {
        this.pendingAutoPlay = false;
        this.play();
      } else {
        el.pause();
      }
    }
  }

  play(): void {
    const el = this.element;
    if (!el || !this.currentSrc) return;
    const promise = el.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch((err: unknown) => {
        if (this.destroyed) return;
        const name = err instanceof Error ? err.name : '';
        if (name === 'NotAllowedError') {
          this.callbacks.onAutoplayBlocked?.();
        }
      });
    }
  }

  pause(): void {
    this.pendingAutoPlay = false;
    const el = this.element;
    if (!el) return;
    el.pause();
  }

  seekTo(seconds: number): void {
    const el = this.element;
    if (!el) {
      this.pendingSeekSeconds = Math.max(0, seconds);
      return;
    }
    if (el.readyState >= 1) {
      el.currentTime = Math.max(0, seconds);
    } else {
      this.pendingSeekSeconds = Math.max(0, seconds);
    }
  }

  getCurrentTimeSeconds(): number {
    if (!this.element || !Number.isFinite(this.element.currentTime)) return 0;
    return this.element.currentTime;
  }

  getDurationSeconds(): number {
    if (!this.element || !Number.isFinite(this.element.duration)) return 0;
    return this.element.duration;
  }

  getPlaybackRate(): number {
    return this.element?.playbackRate || 1;
  }

  setPlaybackRate(rate: number): void {
    if (!this.element) return;
    try {
      this.element.playbackRate = Math.max(0.5, Math.min(2, rate));
    } catch {
      // Ignore unsupported playback rates
    }
  }

  setVolume(volume: number): void {
    if (!this.element) return;
    this.element.volume = Math.max(0, Math.min(1, volume / 100));
  }

  mute(): void {
    if (!this.element) return;
    this.element.muted = true;
  }

  unMute(): void {
    if (!this.element) return;
    this.element.muted = false;
  }

  getStatus(): PlayerPlaybackStatus {
    return this.status;
  }

  clearSource(): void {
    this.pause();
    this.currentSrc = null;
    this.pendingSeekSeconds = null;
    this.pendingAutoPlay = false;
    this.status = 'UNSTARTED';
    if (this.element) {
      this.element.removeAttribute('src');
      this.element.load();
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.clearSource();
    this.detachElement();
  }
}
