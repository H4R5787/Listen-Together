import { describe, expect, it } from 'vitest';
import { ClockSyncEstimator, computeClockSample } from '../clockSync.js';

describe('clockSync', () => {
  it('computes accurate offset when client clock lags behind server clock', () => {
    // Client clock is 500ms behind server clock; network delay is 20ms each way.
    const sample = computeClockSample({
      t0Wall: 1000,
      serverReceiveTime: 1520,
      serverSendTime: 1522,
      t3Wall: 1042,
      rttMs: 42,
    });

    expect(sample.rttMs).toBe(40);
    expect(sample.offsetMs).toBe(500);
  });

  it('filters outlier RTT spikes and picks lowest-RTT samples', () => {
    const estimator = new ClockSyncEstimator(8);

    // Normal samples with ~20ms RTT and +250ms server offset
    estimator.addSample({
      t0Wall: 1000,
      serverReceiveTime: 1260,
      serverSendTime: 1260,
      t3Wall: 1020,
      rttMs: 20,
    });
    estimator.addSample({
      t0Wall: 2000,
      serverReceiveTime: 2262,
      serverSendTime: 2262,
      t3Wall: 2024,
      rttMs: 24,
    });
    // Spiked asymmetric sample (300ms RTT, skewed offset)
    estimator.addSample({
      t0Wall: 3000,
      serverReceiveTime: 3500,
      serverSendTime: 3500,
      t3Wall: 3300,
      rttMs: 300,
    });
    estimator.addSample({
      t0Wall: 4000,
      serverReceiveTime: 4259,
      serverSendTime: 4259,
      t3Wall: 4018,
      rttMs: 18,
    });

    expect(estimator.getSampleCount()).toBe(4);
    expect(estimator.getRttMs()).toBe(18);
    expect(estimator.getOffsetMs()).toBe(250);
    expect(estimator.getEstimatedServerNow(10_000)).toBe(10_250);
  });
});
