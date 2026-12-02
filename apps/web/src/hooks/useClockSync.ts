import { useCallback, useEffect, useRef } from 'react';
import { ClockSyncEstimator } from '@listen-together/shared';
import type { AppSocket } from '../lib/socket';
import { useRoomStore } from '../stores/roomStore';

export function useClockSync(socket: AppSocket | null, connected: boolean) {
  const estimatorRef = useRef(new ClockSyncEstimator(8));
  const setClockMetrics = useRoomStore((s) => s.setClockMetrics);

  const sendPing = useCallback(() => {
    if (!socket || !socket.connected) return;
    const t0Perf = performance.now();
    const t0Wall = Date.now();

    socket.emit('sync:ping', { clientSendTime: t0Wall }, (pong) => {
      if (!pong) return;
      const t3Perf = performance.now();
      const t3Wall = Date.now();
      const rttMs = Math.max(0, t3Perf - t0Perf);

      estimatorRef.current.addSample({
        t0Wall,
        t3Wall,
        rttMs,
        serverReceiveTime: pong.serverReceiveTime,
        serverSendTime: pong.serverSendTime,
      });

      setClockMetrics(estimatorRef.current.getOffsetMs(), estimatorRef.current.getRttMs());
    });
  }, [socket, setClockMetrics]);

  const runBurst = useCallback(() => {
    if (!socket || !socket.connected) return;
    let count = 0;
    sendPing();
    const burstId = window.setInterval(() => {
      count += 1;
      if (count >= 4 || !socket.connected) {
        window.clearInterval(burstId);
        return;
      }
      sendPing();
    }, 220);
  }, [socket, sendPing]);

  useEffect(() => {
    if (!connected || !socket) return;

    runBurst();
    const periodicId = window.setInterval(sendPing, 15_000);

    return () => {
      window.clearInterval(periodicId);
    };
  }, [connected, socket, runBurst, sendPing]);

  const getEstimatedServerNow = useCallback(() => {
    return estimatorRef.current.getEstimatedServerNow(Date.now());
  }, []);

  return {
    getEstimatedServerNow,
    runBurst,
  };
}
