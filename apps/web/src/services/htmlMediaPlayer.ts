import type { PlayerAdapter, PlayerCallbacks, PlayerPlaybackStatus } from './playerAdapter';

export class HtmlMediaPlayerAdapter implements PlayerAdapter {
  public readonly supportsFinePlaybackRate = true;
  private element: HTMLMediaElement | null = null;
  private currentSrc: string | null = null;
  private pendingSeekSeconds: number | null = null;
  private pendingAutoPlay = false;
  private desiredPlaying = false;
  private playPending = false;
  private isSeeking = false;
  private isLoadingTrack = false;
  private status: PlayerPlaybackStatus = 'UNSTARTED';
  private destroyed = false;

  constructor(private readonly callbacks: PlayerCallbacks) {}

  attachElement(el: HTMLMediaElement | null): void {
    if (this.element === el) return;
    this.detachElement();
    this.element = el;
    if (!el) return;

    el.addEventListener('loadedmetadata', this.handleLoadedMetadata);
    el.addEventListener('loadeddata', this.handleLoadedData);
    el.addEventListener('canplay', this.handleCanPlay);
    el.addEventListener('canplaythrough', this.handleCanPlay);
    el.addEventListener('playing', this.handlePlaying);
    el.addEventListener('pause', this.handlePause);
    el.addEventListener('seeking', this.handleSeeking);
    el.addEventListener('seeked', this.handleSeeked);
    el.addEventListener('waiting', this.handleWaiting);
    el.addEventListener('stalled', this.handleWaiting);
    el.addEventListener('ended', this.handleEnded);
    el.addEventListener('error', this.handleError);
    this.callbacks.onReady?.();
  }

  private detachElement(): void {
    const el = this.element;
    if (!el) return;
    el.removeEventListener('loadedmetadata', this.handleLoadedMetadata);
    el.removeEventListener('loadeddata', this.handleLoadedData);
    el.removeEventListener('canplay', this.handleCanPlay);
    el.removeEventListener('canplaythrough', this.handleCanPlay);
    el.removeEventListener('playing', this.handlePlaying);
    el.removeEventListener('pause', this.handlePause);
    el.removeEventListener('seeking', this.handleSeeking);
    el.removeEventListener('seeked', this.handleSeeked);
    el.removeEventListener('waiting', this.handleWaiting);
    el.removeEventListener('stalled', this.handleWaiting);
    el.removeEventListener('ended', this.handleEnded);
    el.removeEventListener('error', this.handleError);
    this.element = null;
  }

  private handleLoadedMetadata = (): void => {
    const el = this.element;
    if (!el || this.destroyed) return;
    this.isLoadingTrack = false;
    if (this.pendingSeekSeconds !== null) {
      const target = Math.max(0, this.pendingSeekSeconds);
      this.pendingSeekSeconds = null;
      if (Math.abs(el.currentTime - target) > 0.35) {
        this.isSeeking = true;
        el.currentTime = target;
      }
    }
    if (this.pendingAutoPlay && this.desiredPlaying) {
      this.pendingAutoPlay = false;
      this.status = 'BUFFERING';
      this.play();
    } else {
      this.status = el.paused ? 'CUED' : 'PLAYING';
    }
  };

  private handleLoadedData = (): void => {
    const el = this.element;
    if (!el || this.destroyed) return;
    this.isLoadingTrack = false;
    if (this.desiredPlaying && el.paused && !this.playPending) {
      this.play();
    }
  };

  private handleCanPlay = (): void => {
    const el = this.element;
    if (!el || this.destroyed) return;
    this.isLoadingTrack = false;
    if (this.desiredPlaying && el.paused && !this.playPending && !this.isSeeking) {
      this.play();
      return;
    }
    if (this.status === 'BUFFERING' && !el.seeking) {
      this.status = el.paused ? 'PAUSED' : 'PLAYING';
      this.callbacks.onStateChange?.(this.status);
    }
  };

  private handleSeeking = (): void => {
    if (this.destroyed) return;
    this.isSeeking = true;
    this.status = 'BUFFERING';
    this.callbacks.onStateChange?.('BUFFERING');
  };

  private handleSeeked = (): void => {
    const el = this.element;
    if (!el || this.destroyed) return;
    this.isSeeking = false;
    if (this.desiredPlaying && el.paused && !this.playPending) {
      this.status = 'BUFFERING';
      this.play();
      return;
    }
    this.status = el.paused ? 'PAUSED' : 'PLAYING';
    this.callbacks.onStateChange?.(this.status);
  };

  private handlePlaying = (): void => {
    if (this.destroyed) return;
    this.isLoadingTrack = false;
    this.isSeeking = false;
    this.playPending = false;
    this.status = 'PLAYING';
    this.callbacks.onStateChange?.('PLAYING');
  };

  private handlePause = (): void => {
    const el = this.element;
    if (this.destroyed || el?.ended) return;
    this.playPending = false;
    if (this.isLoadingTrack || this.isSeeking || el?.seeking) {
      return;
    }
    this.status = 'PAUSED';
    this.callbacks.onStateChange?.('PAUSED');
  };

  private handleWaiting = (): void => {
    if (this.destroyed) return;
    if (this.desiredPlaying || !this.element?.paused) {
      this.status = 'BUFFERING';
      this.callbacks.onStateChange?.('BUFFERING');
    }
  };

  private handleEnded = (): void => {
    if (this.destroyed) return;
    this.desiredPlaying = false;
    this.playPending = false;
    this.isSeeking = false;
    this.isLoadingTrack = false;
    this.status = 'ENDED';
    this.callbacks.onStateChange?.('ENDED');
  };

  private handleError = (): void => {
    if (this.destroyed || !this.currentSrc) return;
    this.playPending = false;
    this.isSeeking = false;
    this.isLoadingTrack = false;
    this.callbacks.onError?.(-1, 'Unable to play this uploaded media file in your browser.');
  };

  loadTrack(streamUrl: string, startSeconds: number, autoPlay: boolean): void {
    const el = this.element;
    const target = Math.max(0, startSeconds);
    this.currentSrc = streamUrl;
    this.desiredPlaying = autoPlay;
    this.pendingSeekSeconds = target;
    this.pendingAutoPlay = autoPlay;
    this.playPending = false;
    this.isSeeking = false;

    if (!el) return;

    if (el.getAttribute('src') !== streamUrl) {
      this.isLoadingTrack = true;
      this.status = autoPlay ? 'BUFFERING' : 'UNSTARTED';
      el.src = streamUrl;
      el.load();
    } else {
      this.isLoadingTrack = false;
      if (el.readyState >= 1) {
        if (Math.abs(el.currentTime - target) > 0.35) {
          this.isSeeking = true;
          el.currentTime = target;
        }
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
    this.desiredPlaying = true;
    if (!el.paused && !el.ended) {
      this.status = el.readyState >= 3 ? 'PLAYING' : 'BUFFERING';
      return;
    }
    if (this.playPending) return;

    this.playPending = true;
    this.status = 'BUFFERING';
    const promise = el.play();
    if (promise && typeof promise.then === 'function') {
      promise
        .then(() => {
          this.playPending = false;
          if (this.destroyed) return;
          if (!el.paused && !el.ended) {
            this.status = el.readyState >= 3 ? 'PLAYING' : 'BUFFERING';
          }
        })
        .catch((err: unknown) => {
          this.playPending = false;
          if (this.destroyed) return;
          const name = err instanceof Error ? err.name : '';
          if (name === 'NotAllowedError') {
            this.desiredPlaying = false;
            this.status = 'PAUSED';
            this.callbacks.onAutoplayBlocked?.();
          }
        });
    } else {
      this.playPending = false;
    }
  }

  pause(): void {
    this.desiredPlaying = false;
    this.pendingAutoPlay = false;
    this.playPending = false;
    const el = this.element;
    if (!el) return;
    if (!el.paused) {
      el.pause();
    }
  }

  seekTo(seconds: number): void {
    if (!this.currentSrc) return;
    const target = Math.max(0, seconds);
    const el = this.element;
    if (!el) {
      this.pendingSeekSeconds = target;
      return;
    }
    if (el.readyState >= 1) {
      if (Math.abs(el.currentTime - target) <= 0.35) {
        return;
      }
      this.isSeeking = true;
      this.status = 'BUFFERING';
      el.currentTime = target;
    } else {
      this.pendingSeekSeconds = target;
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
    if (this.destroyed) return 'UNSTARTED';
    const el = this.element;
    if (el) {
      if ((this.isLoadingTrack || this.playPending || this.isSeeking || el.seeking) && this.desiredPlaying) {
        return 'BUFFERING';
      }
      if (!el.paused && !el.ended) {
        return el.readyState >= 3 ? 'PLAYING' : 'BUFFERING';
      }
    }
    return this.status;
  }

  clearSource(): void {
    this.pause();
    this.currentSrc = null;
    this.pendingSeekSeconds = null;
    this.pendingAutoPlay = false;
    this.desiredPlaying = false;
    this.playPending = false;
    this.isSeeking = false;
    this.isLoadingTrack = false;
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
