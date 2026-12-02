import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import type { ConnectionStatus } from '../../stores/roomStore';

interface SyncStatusBadgeProps {
  connectionStatus: ConnectionStatus;
  driftMs: number;
  rttMs: number | null;
  clockOffsetMs: number;
  onResync: () => void;
}

export function SyncStatusBadge({
  connectionStatus,
  driftMs,
  rttMs,
  clockOffsetMs,
  onResync,
}: SyncStatusBadgeProps) {
  const absDrift = Math.abs(driftMs);
  const inTolerance = absDrift <= 200;

  const statusColor =
    connectionStatus !== 'connected'
      ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
      : inTolerance
        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
        : 'border-sky-500/30 bg-sky-500/10 text-sky-300';

  const label =
    connectionStatus === 'connected'
      ? inTolerance
        ? `Synced · ${absDrift}ms`
        : `Correcting · ${driftMs > 0 ? '+' : ''}${driftMs}ms`
      : connectionStatus === 'reconnecting'
        ? 'Reconnecting...'
        : 'Connecting...';

  return (
    <div className="flex items-center gap-2">
      <div
        className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${statusColor}`}
        title={`RTT: ${rttMs ?? '-'}ms | Clock offset: ${clockOffsetMs}ms | Drift: ${driftMs}ms`}
      >
        {connectionStatus === 'connected' ? (
          <Wifi className="h-3.5 w-3.5" />
        ) : (
          <WifiOff className="h-3.5 w-3.5" />
        )}
        <span className="font-mono">{label}</span>
        {rttMs !== null && connectionStatus === 'connected' && (
          <span className="hidden md:inline text-[11px] opacity-75 font-mono">
            · RTT {rttMs}ms
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={onResync}
        title="Force resynchronize with room"
        className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.1] px-2.5 py-1 text-xs text-zinc-300 hover:text-white transition"
      >
        <RefreshCw className="h-3 w-3" />
        <span className="hidden sm:inline">Resync</span>
      </button>
    </div>
  );
}
