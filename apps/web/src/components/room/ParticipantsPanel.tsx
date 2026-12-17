import { Crown, Users } from 'lucide-react';
import type { RoomParticipantDTO } from '@listen-together/shared';
import { Avatar } from '../common/Avatar';

interface ParticipantsPanelProps {
  participants: RoomParticipantDTO[];
  currentUserId: string | undefined;
  maxParticipants?: number;
}

export function ParticipantsPanel({
  participants,
  currentUserId,
  maxParticipants,
}: ParticipantsPanelProps) {
  const connectedCount = participants.filter((p) => p.isConnected).length;

  return (
    <div className="glass-surface rounded-2xl p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Listeners</h2>
          <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-mono text-zinc-300">
            {maxParticipants ? `${participants.length}/${maxParticipants}` : participants.length}
          </span>
        </div>
        <span className="font-mono text-xs text-zinc-400">
          {connectedCount} online
        </span>
      </div>

      <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
        {participants.map((p) => (
          <div
            key={p.id}
            className="flex items-center justify-between gap-2.5 rounded-xl bg-white/[0.025] border border-white/[0.05] px-3 py-2"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="relative">
                <Avatar name={p.displayName} avatarUrl={p.avatarUrl} size="sm" />
                <span
                  className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-obsidian-900 ${
                    p.isConnected ? 'bg-emerald-400' : 'bg-zinc-600'
                  }`}
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-xs font-medium text-white">
                    {p.displayName}
                  </span>
                  {p.userId === currentUserId && (
                    <span className="text-[10px] text-zinc-400">(you)</span>
                  )}
                </div>
                <div className="text-[11px] text-zinc-500">
                  {p.isConnected ? 'Online' : 'Reconnecting'}
                </div>
              </div>
            </div>

            {p.role === 'HOST' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-500/30 px-2 py-0.5 text-[10px] font-medium text-amber-300 shrink-0">
                <Crown className="h-3 w-3" />
                Host
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
