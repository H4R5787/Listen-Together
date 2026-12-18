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
  const inTolerance = absDrift <= 800;

  const statusColor =
    connectionStatus !== 'connected'
      ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
      : inTolerance
        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
        : 'border-sky-500/30 bg-sky-500/10 text-sky-300';

  const compactLabel =
    connectionStatus === 'connected'
      ? inTolerance
        ? 'Synced'
        : 'Syncing'
      : connectionStatus === 'reconnecting'
        ? 'Reconnecting'
        : 'Connecting';

  const fullLabel =
    connectionStatus === 'connected'
      ? inTolerance
        ? `Synced · ${absDrift}ms`
        : `Syncing · ${driftMs > 0 ? '+' : ''}${driftMs}ms`
      : connectionStatus === 'reconnecting'
        ? 'Reconnecting...'
        : 'Connecting...';

  return (
    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
      <div
        className={`inline-flex items-center gap-1.5 rounded-full border px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-medium whitespace-nowrap shrink-0 tabular-nums ${statusColor}`}
        title={`RTT: ${rttMs ?? '-'}ms | Clock offset: ${clockOffsetMs}ms | Drift: ${driftMs}ms`}
      >
        {connectionStatus === 'connected' ? (
          <Wifi className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
        ) : (
          <WifiOff className="h-3 w-3 sm:h-3.5 sm:w-3.5 shrink-0" />
        )}
        <span className="font-mono sm:hidden">{compactLabel}</span>
        <span className="hidden sm:inline font-mono">{fullLabel}</span>
        {rttMs !== null && connectionStatus === 'connected' && (
          <span className="hidden xl:inline text-[11px] opacity-75 font-mono">
            · RTT {rttMs}ms
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={onResync}
        title="Force resynchronize with room"
        aria-label="Resync playback"
        className="inline-flex h-8 w-8 sm:h-auto sm:w-auto items-center justify-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.1] sm:px-2.5 sm:py-1 text-xs text-zinc-300 hover:text-white transition whitespace-nowrap shrink-0"
      >
        <RefreshCw className="h-3.5 w-3.5 sm:h-3 sm:w-3 shrink-0" />
        <span className="hidden md:inline">Resync</span>
      </button>
    </div>
  );
}
