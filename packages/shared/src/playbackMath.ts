import type { PlaybackStateDTO } from './types.js';

export function clampPositionMs(positionMs: number, durationMs: number | null): number {
  const nonNegative = Math.max(0, Math.round(positionMs));
  if (durationMs !== null && durationMs > 0) {
    return Math.min(nonNegative, durationMs);
  }
  return nonNegative;
}

export function computeExpectedPositionMs(
  state: Pick<
    PlaybackStateDTO,
    'currentTrackId' | 'isPlaying' | 'positionMs' | 'startedAtServerTime' | 'durationMs'
  >,
  serverNow: number,
): number {
  if (!state.currentTrackId) return 0;
  if (!state.isPlaying) {
    return clampPositionMs(state.positionMs, state.durationMs);
  }
  const elapsedMs = Math.max(0, serverNow - state.startedAtServerTime);
  return clampPositionMs(state.positionMs + elapsedMs, state.durationMs);
}

export function applyPlayTransition(state: PlaybackStateDTO, now: number): PlaybackStateDTO {
  if (!state.currentTrackId || state.isPlaying) {
    return state;
  }
  const clampedPos = clampPositionMs(state.positionMs, state.durationMs);
  return {
    ...state,
    isPlaying: true,
    positionMs: clampedPos,
    startedAtServerTime: now,
    stateVersion: state.stateVersion + 1,
    updatedAt: now,
    serverNow: now,
  };
}

export function applyPauseTransition(state: PlaybackStateDTO, now: number): PlaybackStateDTO {
  if (!state.currentTrackId || !state.isPlaying) {
    return state;
  }
  const currentPos = computeExpectedPositionMs(state, now);
  return {
    ...state,
    isPlaying: false,
    positionMs: currentPos,
    startedAtServerTime: now,
    stateVersion: state.stateVersion + 1,
    updatedAt: now,
    serverNow: now,
  };
}

export function applySeekTransition(
  state: PlaybackStateDTO,
  targetPositionMs: number,
  now: number,
): PlaybackStateDTO {
  if (!state.currentTrackId) {
    return state;
  }
  const clampedPos = clampPositionMs(targetPositionMs, state.durationMs);
  return {
    ...state,
    positionMs: clampedPos,
    startedAtServerTime: now,
    stateVersion: state.stateVersion + 1,
    updatedAt: now,
    serverNow: now,
  };
}
