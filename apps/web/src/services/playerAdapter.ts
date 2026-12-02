export type PlayerPlaybackStatus =
  | 'UNSTARTED'
  | 'ENDED'
  | 'PLAYING'
  | 'PAUSED'
  | 'BUFFERING'
  | 'CUED';

export interface PlayerCallbacks {
  onReady?: () => void;
  onStateChange?: (status: PlayerPlaybackStatus) => void;
  onError?: (code: number, message: string) => void;
  onAutoplayBlocked?: () => void;
}

export interface PlayerAdapter {
  readonly supportsFinePlaybackRate: boolean;
  loadTrack(providerTrackId: string, startSeconds: number, autoPlay: boolean): void;
  play(): void;
  pause(): void;
  seekTo(seconds: number): void;
  getCurrentTimeSeconds(): number;
  getDurationSeconds(): number;
  getPlaybackRate(): number;
  setPlaybackRate(rate: number): void;
  setVolume(volume: number): void;
  mute(): void;
  unMute(): void;
  getStatus(): PlayerPlaybackStatus;
  destroy(): void;
}
