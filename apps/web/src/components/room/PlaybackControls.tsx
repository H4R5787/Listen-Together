import { useEffect, useState } from 'react';
import {
  computeExpectedPositionMs,
  type PlaybackStateDTO,
  type VoteSkipStateDTO,
} from '@listen-together/shared';
import {
  Pause,
  Play,
  SkipForward,
  ThumbsUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatMs } from '../../lib/format';
import type { PlayerAdapter } from '../../services/playerAdapter';

interface PlaybackControlsProps {
  playback: PlaybackStateDTO | null;
  voteSkip: VoteSkipStateDTO | null;
  currentUserId: string | undefined;
  canControl: boolean;
  canSkip: boolean;
  isVoteSkipMode: boolean;
  getEstimatedServerNow: () => number;
  playerAdapter: PlayerAdapter | null;
  onPlay: () => void;
  onPause: () => void;
  onSeek: (positionMs: number) => void;
  onSkip: () => void;
  onVoteSkip: () => void;
}

export function PlaybackControls({
  playback,
  voteSkip,
  currentUserId,
  canControl,
  canSkip,
  isVoteSkipMode,
  getEstimatedServerNow,
  playerAdapter,
  onPlay,
  onPause,
  onSeek,
  onSkip,
  onVoteSkip,
}: PlaybackControlsProps) {
  const [displayPosMs, setDisplayPosMs] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [dragPosMs, setDragPosMs] = useState(0);
  const [volume, setVolume] = useState(85);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const updatePosition = () => {
      if (!playback || !playback.currentTrack) {
        setDisplayPosMs(0);
        return;
      }
      if (!isDragging) {
        setDisplayPosMs(computeExpectedPositionMs(playback, getEstimatedServerNow()));
      }
    };

    updatePosition();
    const id = window.setInterval(updatePosition, 250);
    return () => window.clearInterval(id);
  }, [playback, isDragging, getEstimatedServerNow]);

  const track = playback?.currentTrack ?? null;
  const fallbackDuration = playerAdapter ? Math.round(playerAdapter.getDurationSeconds() * 1000) : 0;
  const durationMs = track?.durationMs ?? (fallbackDuration > 0 ? fallbackDuration : 0);
  const effectivePosMs = isDragging ? dragPosMs : displayPosMs;

  const hasVoted = Boolean(
    currentUserId && voteSkip?.voterIds.includes(currentUserId),
  );

  function handleVolumeChange(nextVol: number) {
    setVolume(nextVol);
    setMuted(nextVol === 0);
    if (playerAdapter) {
      if (nextVol === 0) {
        playerAdapter.mute();
      } else {
        playerAdapter.unMute();
        playerAdapter.setVolume(nextVol);
      }
    }
  }

  function toggleMute() {
    if (!playerAdapter) {
      setMuted((m) => !m);
      return;
    }
    if (muted) {
      playerAdapter.unMute();
      playerAdapter.setVolume(volume > 0 ? volume : 75);
      setMuted(false);
    } else {
      playerAdapter.mute();
      setMuted(true);
    }
  }

  return (
    <div className="glass-surface rounded-2xl p-4 sm:p-5 space-y-4">
      {/* Track Info */}
      <div className="flex items-center gap-3.5">
        {track?.artworkUrl ? (
          <img
            src={track.artworkUrl}
            alt={track.title}
            className="h-14 w-14 rounded-xl object-cover border border-white/10 shrink-0"
          />
        ) : (
          <div className="h-14 w-14 rounded-xl bg-white/[0.05] border border-white/[0.08] shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="truncate text-base font-semibold text-white">
            {track ? track.title : 'Waiting for a track'}
          </div>
          <div className="truncate text-xs sm:text-sm text-zinc-400">
            {track ? track.artist : 'Add any song from the queue panel'}
          </div>
        </div>
      </div>

      {/* Progress / Seek Slider */}
      <div className="space-y-1.5">
        <input
          type="range"
          aria-label="Seek playback position"
          min={0}
          max={Math.max(durationMs, 1000)}
          step={500}
          disabled={!track || !canControl || durationMs <= 0}
          value={Math.min(effectivePosMs, Math.max(durationMs, 1000))}
          onMouseDown={() => {
            setIsDragging(true);
            setDragPosMs(displayPosMs);
          }}
          onTouchStart={() => {
            setIsDragging(true);
            setDragPosMs(displayPosMs);
          }}
          onChange={(e) => setDragPosMs(Number(e.target.value))}
          onMouseUp={(e) => {
            setIsDragging(false);
            onSeek(Number((e.target as HTMLInputElement).value));
          }}
          onTouchEnd={() => {
            setIsDragging(false);
            onSeek(dragPosMs);
          }}
          className="w-full h-1.5 accent-emerald-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
        />
        <div className="flex items-center justify-between font-mono text-[11px] text-zinc-400">
          <span>{formatMs(effectivePosMs)}</span>
          <span>{durationMs > 0 ? formatMs(durationMs) : '--:--'}</span>
        </div>
      </div>

      {/* Transport & Social Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            disabled={!track || !canControl}
            onClick={() => (playback?.isPlaying ? onPause() : onPlay())}
            aria-label={playback?.isPlaying ? 'Pause' : 'Play'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition disabled:opacity-40 disabled:cursor-not-allowed shadow-lg shadow-emerald-500/15"
          >
            {playback?.isPlaying ? (
              <Pause className="h-5 w-5 fill-current" />
            ) : (
              <Play className="h-5 w-5 fill-current ml-0.5" />
            )}
          </button>

          {canSkip && (
            <button
              type="button"
              disabled={!track}
              onClick={onSkip}
              aria-label="Skip track"
              title="Skip to next track"
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] px-3.5 py-2.5 text-xs font-medium text-white transition disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <SkipForward className="h-4 w-4" />
              <span>Skip</span>
            </button>
          )}

          {track && (
            <button
              type="button"
              onClick={onVoteSkip}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium transition ${
                hasVoted
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] text-zinc-200'
              }`}
              title={isVoteSkipMode ? 'Vote to skip current track' : 'Cast skip vote'}
            >
              <ThumbsUp className="h-3.5 w-3.5" />
              <span>
                Vote Skip ({voteSkip?.voteCount ?? 0}/{voteSkip?.requiredVotes ?? 1})
              </span>
            </button>
          )}
        </div>

        {/* Local Volume */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.06] transition"
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>
          <input
            type="range"
            aria-label="Local volume"
            min={0}
            max={100}
            value={muted ? 0 : volume}
            onChange={(e) => handleVolumeChange(Number(e.target.value))}
            className="w-20 sm:w-24 accent-emerald-500"
          />
        </div>
      </div>

      {!canControl && (
        <p className="text-[11px] text-zinc-400">
          Host-only playback controls enabled. Use Vote Skip or chat to suggest changes.
        </p>
      )}
    </div>
  );
}
