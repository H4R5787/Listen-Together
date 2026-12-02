import { computeExpectedPositionMs, type PlaybackStateDTO } from '@listen-together/shared';
import { logger } from '../../config/logger.js';

export type TrackEndCallback = (
  roomId: string,
  trackId: string,
  stateVersion: number,
) => Promise<void>;

export class TrackTimerService {
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private onTrackEnd: TrackEndCallback | null = null;

  setHandler(handler: TrackEndCallback): void {
    this.onTrackEnd = handler;
  }

  scheduleForState(state: PlaybackStateDTO): void {
    this.clear(state.roomId);

    if (!state.isPlaying || !state.currentTrackId || !state.durationMs || state.durationMs <= 0) {
      return;
    }

    const now = Date.now();
    const currentPos = computeExpectedPositionMs(state, now);
    // Add 650ms grace so client-reported trackEnded arrives cleanly first when possible.
    const remainingMs = Math.max(250, state.durationMs - currentPos + 650);

    const trackId = state.currentTrackId;
    const stateVersion = state.stateVersion;

    const timer = setTimeout(() => {
      this.timers.delete(state.roomId);
      if (this.onTrackEnd) {
        this.onTrackEnd(state.roomId, trackId, stateVersion).catch((err) => {
          logger.error({ err, roomId: state.roomId }, 'Failed to process scheduled track end');
        });
      }
    }, remainingMs);

    if (typeof timer.unref === 'function') {
      timer.unref();
    }

    this.timers.set(state.roomId, timer);
  }

  clear(roomId: string): void {
    const existing = this.timers.get(roomId);
    if (existing) {
      clearTimeout(existing);
      this.timers.delete(roomId);
    }
  }

  clearAll(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
  }
}

export const trackTimerService = new TrackTimerService();
