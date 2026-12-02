export interface ClockSampleInput {
  t0Wall: number;
  t3Wall: number;
  rttMs: number;
  serverReceiveTime: number;
  serverSendTime: number;
}

export interface ClockSample {
  offsetMs: number;
  rttMs: number;
  recordedAt: number;
}

export function computeClockSample(input: ClockSampleInput): ClockSample {
  const serverProcessingMs = Math.max(0, input.serverSendTime - input.serverReceiveTime);
  const rttMs = Math.max(0, input.rttMs - serverProcessingMs);
  const offsetMs =
    (input.serverReceiveTime - input.t0Wall + (input.serverSendTime - input.t3Wall)) / 2;

  return {
    offsetMs,
    rttMs,
    recordedAt: input.t3Wall,
  };
}

export class ClockSyncEstimator {
  private samples: ClockSample[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples = 8) {
    this.maxSamples = maxSamples;
  }

  addSample(input: ClockSampleInput): ClockSample {
    const sample = computeClockSample(input);
    this.samples.push(sample);
    if (this.samples.length > this.maxSamples) {
      this.samples.shift();
    }
    return sample;
  }

  getSampleCount(): number {
    return this.samples.length;
  }

  getOffsetMs(): number {
    if (this.samples.length === 0) return 0;

    const sortedByRtt = [...this.samples].sort((a, b) => a.rttMs - b.rttMs);
    const mid = Math.floor(sortedByRtt.length / 2);
    const medianRtt = sortedByRtt[mid]?.rttMs ?? 0;
    const outlierCutoff = Math.max(medianRtt * 2, medianRtt + 50);

    const filtered = sortedByRtt.filter((s) => s.rttMs <= outlierCutoff);
    const pool = filtered.length > 0 ? filtered : sortedByRtt;

    // Take the lowest-RTT half (minimum 1) to reduce asymmetric queueing skew.
    const takeCount = Math.max(1, Math.ceil(pool.length / 2));
    const best = pool.slice(0, takeCount);
    const sum = best.reduce((acc, s) => acc + s.offsetMs, 0);
    return Math.round(sum / best.length);
  }

  getRttMs(): number | null {
    if (this.samples.length === 0) return null;
    const sorted = [...this.samples].sort((a, b) => a.rttMs - b.rttMs);
    const best = sorted[0];
    return best ? Math.round(best.rttMs) : null;
  }

  getEstimatedServerNow(clientNow = Date.now()): number {
    return clientNow + this.getOffsetMs();
  }

  reset(): void {
    this.samples = [];
  }
}
