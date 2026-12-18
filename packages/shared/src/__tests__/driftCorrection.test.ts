import { describe, expect, it } from 'vitest';
import { evaluateDrift } from '../driftCorrection.js';

describe('driftCorrection', () => {
  it('returns NONE when drift is within default 200ms tolerance', () => {
    const res = evaluateDrift({
      hasTrack: true,
      isPlaying: true,
      isBuffering: false,
      expectedPositionMs: 30_000,
      actualPositionMs: 30_150,
      actualIsPlaying: true,
      currentPlaybackRate: 1,
      nowMs: 50_000,
      lastSeekAtMs: 0,
      consecutiveDriftCount: 1,
    });

    expect(res.action).toBe('NONE');
    expect(res.nextConsecutiveDriftCount).toBe(0);
  });

  it('uses playback rate adjustment for small drift when provider supports fine rates', () => {
    const res = evaluateDrift({
      hasTrack: true,
      isPlaying: true,
      isBuffering: false,
      expectedPositionMs: 30_000,
      actualPositionMs: 29_550, // 450ms behind
      actualIsPlaying: true,
      currentPlaybackRate: 1,
      nowMs: 50_000,
      lastSeekAtMs: 0,
      consecutiveDriftCount: 0,
      config: { supportsFinePlaybackRate: true },
    });

    expect(res.action).toBe('RATE_ADJUST');
    expect(res.targetRate).toBe(1.04);
  });

  it('uses consecutive-sample seek with cooldown when provider lacks fine playback rate (YouTube)', () => {
    // First out-of-tolerance sample (450ms) does not immediately seek.
    const first = evaluateDrift({
      hasTrack: true,
      isPlaying: true,
      isBuffering: false,
      expectedPositionMs: 30_000,
      actualPositionMs: 29_550,
      actualIsPlaying: true,
      currentPlaybackRate: 1,
      nowMs: 50_000,
      lastSeekAtMs: 40_000,
      consecutiveDriftCount: 0,
      config: { supportsFinePlaybackRate: false },
    });
    expect(first.action).toBe('NONE');
    expect(first.nextConsecutiveDriftCount).toBe(1);

    // Second consecutive sample triggers SEEK after cooldown.
    const second = evaluateDrift({
      hasTrack: true,
      isPlaying: true,
      isBuffering: false,
      expectedPositionMs: 30_500,
      actualPositionMs: 30_050,
      actualIsPlaying: true,
      currentPlaybackRate: 1,
      nowMs: 50_500,
      lastSeekAtMs: 40_000,
      consecutiveDriftCount: first.nextConsecutiveDriftCount,
      config: { supportsFinePlaybackRate: false },
    });
    expect(second.action).toBe('SEEK');
    expect(second.targetPositionMs).toBe(30_500);
    expect(second.nextConsecutiveDriftCount).toBe(0);
  });

  it('performs immediate seek for large drift (>= 1500ms)', () => {
    const res = evaluateDrift({
      hasTrack: true,
      isPlaying: true,
      isBuffering: false,
      expectedPositionMs: 60_000,
      actualPositionMs: 57_000,
      actualIsPlaying: true,
      currentPlaybackRate: 1,
      nowMs: 10_000,
      lastSeekAtMs: 5_000,
      consecutiveDriftCount: 0,
    });

    expect(res.action).toBe('SEEK');
    expect(res.targetPositionMs).toBe(60_000);
  });

  it('skips drift correction and resets consecutive streak while player is buffering', () => {
    const res = evaluateDrift({
      hasTrack: true,
      isPlaying: true,
      isBuffering: true,
      expectedPositionMs: 60_000,
      actualPositionMs: 55_000,
      actualIsPlaying: false,
      currentPlaybackRate: 1,
      nowMs: 10_000,
      lastSeekAtMs: 0,
      consecutiveDriftCount: 2,
    });

    expect(res.action).toBe('NONE');
    expect(res.nextConsecutiveDriftCount).toBe(0);
  });

  it('suppresses repeated PLAY_AND_SEEK retries during playRetryCooldownMs', () => {
    const res = evaluateDrift({
      hasTrack: true,
      isPlaying: true,
      isBuffering: false,
      expectedPositionMs: 12_000,
      actualPositionMs: 11_400,
      actualIsPlaying: false,
      currentPlaybackRate: 1,
      nowMs: 11_000,
      lastSeekAtMs: 9_800,
      lastPlayAttemptAtMs: 9_800, // 1200ms ago (< 2500ms cooldown)
      consecutiveDriftCount: 0,
    });

    expect(res.action).toBe('NONE');
  });

  it('resumes playback without issuing a disruptive seek when drift is below resyncSeekThresholdMs', () => {
    const res = evaluateDrift({
      hasTrack: true,
      isPlaying: true,
      isBuffering: false,
      expectedPositionMs: 12_000,
      actualPositionMs: 11_350, // 650ms off — just resume playing without seeking
      actualIsPlaying: false,
      currentPlaybackRate: 1,
      nowMs: 20_000,
      lastSeekAtMs: 5_000,
      lastPlayAttemptAtMs: 5_000,
      consecutiveDriftCount: 0,
    });

    expect(res.action).toBe('PLAY_AND_SEEK');
    expect(res.targetPositionMs).toBeUndefined();
  });

  it('pauses and aligns position when authoritative state is paused', () => {
    const res = evaluateDrift({
      hasTrack: true,
      isPlaying: false,
      isBuffering: false,
      expectedPositionMs: 25_000,
      actualPositionMs: 26_200,
      actualIsPlaying: true,
      currentPlaybackRate: 1,
      nowMs: 10_000,
      lastSeekAtMs: 0,
      consecutiveDriftCount: 0,
    });

    expect(res.action).toBe('PAUSE_AND_SYNC');
    expect(res.targetPositionMs).toBe(25_000);
  });
});
