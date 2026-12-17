import { useEffect, type CSSProperties } from 'react';
import { useRoomStore } from '../../stores/roomStore';

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function FloatingReactionsOverlay() {
  const floatingReactions = useRoomStore((s) => s.floatingReactions);
  const removeReaction = useRoomStore((s) => s.removeReaction);
  const pruneReactions = useRoomStore((s) => s.pruneReactions);

  useEffect(() => {
    if (floatingReactions.length === 0) return;

    const intervalId = window.setInterval(() => {
      pruneReactions(Date.now());
    }, 500);

    return () => window.clearInterval(intervalId);
  }, [floatingReactions.length, pruneReactions]);

  if (floatingReactions.length === 0) {
    return null;
  }

  return (
    <div
      aria-live="polite"
      aria-label="Live room reactions"
      className="pointer-events-none fixed inset-0 z-50 overflow-hidden"
    >
      {floatingReactions.map((reaction) => {
        const seed = hashString(reaction.id);
        const leftPercent = 16 + (seed % 68);
        const driftX = ((seed >> 4) % 64) - 32;
        const tilt = ((seed >> 8) % 20) - 10;

        const style = {
          left: `${leftPercent}%`,
          bottom: '5.5rem',
          '--drift-x': `${driftX}px`,
          '--tilt': `${tilt}deg`,
        } as CSSProperties;

        return (
          <div
            key={reaction.id}
            style={style}
            onAnimationEnd={() => removeReaction(reaction.id)}
            className="animate-teams-reaction absolute -translate-x-1/2 flex flex-col items-center gap-1 select-none"
          >
            <span
              className="text-2xl sm:text-3xl leading-none drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)]"
              role="img"
              aria-label={`${reaction.senderName} reacted ${reaction.emoji}`}
            >
              {reaction.emoji}
            </span>
            <span className="rounded-full bg-obsidian-950/80 backdrop-blur-md border border-white/15 px-2 py-0.5 text-[10px] font-medium text-zinc-100 shadow-lg whitespace-nowrap">
              {reaction.senderName}
            </span>
          </div>
        );
      })}
    </div>
  );
}
