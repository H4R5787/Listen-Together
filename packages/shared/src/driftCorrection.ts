export interface DriftConfig {
  toleranceMs: number;
  smallDriftMaxMs: number;
  largeDriftMs: number;
  seekCooldownMs: number;
  largeDriftDebounceMs: number;
  supportsFinePlaybackRate: boolean;
  minConsecutiveDriftSamples: number;
}

export const DEFAULT_DRIFT_CONFIG: DriftConfig = {
  toleranceMs: 200,
  smallDriftMaxMs: 800,
  largeDriftMs: 1500,
  seekCooldownMs: 3000,
  largeDriftDebounceMs: 1000,
  supportsFinePlaybackRate: false,
  minConsecutiveDriftSamples: 2,
};

export interface DriftEvaluationInput {
  hasTrack: boolean;
  isPlaying: boolean;
  isBuffering: boolean;
  expectedPositionMs: number;
  actualPositionMs: number;
  actualIsPlaying: boolean;
  currentPlaybackRate: number;
  nowMs: number;
  lastSeekAtMs: number;
  consecutiveDriftCount: number;
  config?: Partial<DriftConfig>;
}

export type DriftAction =
  | 'NONE'
  | 'PLAY_AND_SEEK'
  | 'PAUSE_AND_SYNC'
  | 'SEEK'
  | 'RATE_ADJUST'
  | 'RESET_RATE';

export interface DriftEvaluationResult {
  action: DriftAction;
  driftMs: number;
  absDriftMs: number;
  targetPositionMs?: number;
  targetRate?: number;
  nextConsecutiveDriftCount: number;
}

export function evaluateDrift(input: DriftEvaluationInput): DriftEvaluationResult {
  const cfg: DriftConfig = { ...DEFAULT_DRIFT_CONFIG, ...input.config };

  if (!input.hasTrack) {
    return {
      action: 'NONE',
      driftMs: 0,
      absDriftMs: 0,
      nextConsecutiveDriftCount: 0,
    };
  }

  // Positive driftMs = client is ahead of server; negative = client is behind server.
  const driftMs = Math.round(input.actualPositionMs - input.expectedPositionMs);
  const absDriftMs = Math.abs(driftMs);

  // Paused authoritative state: ensure client pauses and aligns position if noticeably off.
  if (!input.isPlaying) {
    const needsPause = input.actualIsPlaying;
    const needsPositionSync = absDriftMs > Math.max(cfg.toleranceMs, 250);
    if (needsPause || needsPositionSync) {
      return {
        action: 'PAUSE_AND_SYNC',
        driftMs,
        absDriftMs,
        targetPositionMs: input.expectedPositionMs,
        nextConsecutiveDriftCount: 0,
      };
    }
    if (input.currentPlaybackRate !== 1) {
      return {
        action: 'RESET_RATE',
        driftMs,
        absDriftMs,
        targetRate: 1,
        nextConsecutiveDriftCount: 0,
      };
    }
    return {
      action: 'NONE',
      driftMs,
      absDriftMs,
      nextConsecutiveDriftCount: 0,
    };
  }

  // Authoritative state is playing, but player is buffering — wait for playback to resume.
  if (input.isBuffering) {
    return {
      action: 'NONE',
      driftMs,
      absDriftMs,
      nextConsecutiveDriftCount: input.consecutiveDriftCount,
    };
  }

  // Authoritative state is playing, but local player is paused/cued.
  if (!input.actualIsPlaying) {
    return {
      action: 'PLAY_AND_SEEK',
      driftMs,
      absDriftMs,
      targetPositionMs: input.expectedPositionMs,
      nextConsecutiveDriftCount: 0,
    };
  }

  // Within tolerance: reset drift streak and restore 1.0x rate if previously adjusted.
  if (absDriftMs <= cfg.toleranceMs) {
    if (input.currentPlaybackRate !== 1) {
      return {
        action: 'RESET_RATE',
        driftMs,
        absDriftMs,
        targetRate: 1,
        nextConsecutiveDriftCount: 0,
      };
    }
    return {
      action: 'NONE',
      driftMs,
      absDriftMs,
      nextConsecutiveDriftCount: 0,
    };
  }

  // Large drift: immediate seek (with short debounce to prevent rapid seek loops).
  if (absDriftMs >= cfg.largeDriftMs) {
    if (input.nowMs - input.lastSeekAtMs >= cfg.largeDriftDebounceMs) {
      return {
        action: 'SEEK',
        driftMs,
        absDriftMs,
        targetPositionMs: input.expectedPositionMs,
        nextConsecutiveDriftCount: 0,
      };
    }
    return {
      action: 'NONE',
      driftMs,
      absDriftMs,
      nextConsecutiveDriftCount: input.consecutiveDriftCount + 1,
    };
  }

  // Small drift (toleranceMs < absDriftMs <= smallDriftMaxMs): use rate adjustment if supported.
  if (cfg.supportsFinePlaybackRate && absDriftMs <= cfg.smallDriftMaxMs) {
    // If behind (driftMs < 0), speed up slightly; if ahead (driftMs > 0), slow down slightly.
    const targetRate = driftMs < 0 ? 1.04 : 0.96;
    if (Math.abs(input.currentPlaybackRate - targetRate) > 0.005) {
      return {
        action: 'RATE_ADJUST',
        driftMs,
        absDriftMs,
        targetRate,
        nextConsecutiveDriftCount: input.consecutiveDriftCount + 1,
      };
    }
    return {
      action: 'NONE',
      driftMs,
      absDriftMs,
      nextConsecutiveDriftCount: input.consecutiveDriftCount + 1,
    };
  }

  // Medium drift or provider without fine playback-rate control (e.g., YouTube IFrame API):
  // Require consecutive out-of-tolerance samples + cooldown before seeking to avoid jitter thrashing.
  const nextCount = input.consecutiveDriftCount + 1;
  const cooldownElapsed = input.nowMs - input.lastSeekAtMs >= cfg.seekCooldownMs;
  if (nextCount >= cfg.minConsecutiveDriftSamples && cooldownElapsed) {
    return {
      action: 'SEEK',
      driftMs,
      absDriftMs,
      targetPositionMs: input.expectedPositionMs,
      nextConsecutiveDriftCount: 0,
    };
  }

  return {
    action: 'NONE',
    driftMs,
    absDriftMs,
    nextConsecutiveDriftCount: nextCount,
  };
}
