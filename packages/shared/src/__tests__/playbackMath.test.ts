import { describe, expect, it } from 'vitest';
import {
  applyPauseTransition,
  applyPlayTransition,
  applySeekTransition,
  computeExpectedPositionMs,
} from '../playbackMath.js';
import type { PlaybackStateDTO } from '../types.js';

function baseState(overrides: Partial<PlaybackStateDTO> = {}): PlaybackStateDTO {
  return {
    roomId: '00000000-0000-0000-0000-000000000001',
    currentTrackId: '00000000-0000-0000-0000-000000000010',
    currentTrack: null,
    isPlaying: false,
    positionMs: 10_000,
    startedAtServerTime: 1_000_000,
    durationMs: 180_000,
    stateVersion: 1,
    updatedAt: 1_000_000,
    serverNow: 1_000_000,
    ...overrides,
  };
}

describe('playbackMath', () => {
  it('returns 0 when no track is loaded', () => {
    expect(
      computeExpectedPositionMs(baseState({ currentTrackId: null, isPlaying: true }), 1_050_000),
    ).toBe(0);
  });

  it('returns static positionMs when paused', () => {
    expect(
      computeExpectedPositionMs(baseState({ isPlaying: false, positionMs: 42_500 }), 1_050_000),
    ).toBe(42_500);
  });

  it('advances position by elapsed server time when playing and clamps to duration', () => {
    const playing = baseState({
      isPlaying: true,
      positionMs: 10_000,
      startedAtServerTime: 1_000_000,
      durationMs: 180_000,
    });

    expect(computeExpectedPositionMs(playing, 1_025_000)).toBe(35_000);
    expect(computeExpectedPositionMs(playing, 1_500_000)).toBe(180_000);
  });

  it('handles play, pause, and seek transitions deterministically', () => {
    const paused = baseState({ isPlaying: false, positionMs: 15_000, stateVersion: 3 });
    const played = applyPlayTransition(paused, 2_000_000);
    expect(played.isPlaying).toBe(true);
    expect(played.positionMs).toBe(15_000);
    expect(played.startedAtServerTime).toBe(2_000_000);
    expect(played.stateVersion).toBe(4);

    const pausedAgain = applyPauseTransition(played, 2_012_500);
    expect(pausedAgain.isPlaying).toBe(false);
    expect(pausedAgain.positionMs).toBe(27_500);
    expect(pausedAgain.stateVersion).toBe(5);

    const seeked = applySeekTransition(pausedAgain, 90_000, 2_020_000);
    expect(seeked.positionMs).toBe(90_000);
    expect(seeked.isPlaying).toBe(false);
    expect(seeked.stateVersion).toBe(6);
  });
});
