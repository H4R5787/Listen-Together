import { useEffect, useState } from 'react';
import {
  computeExpectedPositionMs,
  type PlaybackStateDTO,
  type VoteSkipStateDTO,
} from '@listen-together/shared';
import {
  FastForward,
  Film,
  Music,
  Pause,
  Play,
  Rewind,
  RotateCcw,
  SkipBack,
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
  canVoteSkip?: boolean;
  isHostOnlyMode?: boolean;
  isVoteSkipMode: boolean;
  getEstimatedServerNow: () => number;
  playerAdapter: PlayerAdapter | null;
  onPlay: () => void;
  onPause: () => void;
  onSeek: (positionMs: number) => void;
  onSkip: () => void;
  onPrevious?: () => void;
  onReplay?: () => void;
  onVoteSkip: () => void;
}

export function PlaybackControls({
  playback,
  voteSkip,
  currentUserId,
  canControl,
  canSkip,
  canVoteSkip = true,
  isHostOnlyMode = false,
  isVoteSkipMode,
  getEstimatedServerNow,
  playerAdapter,
  onPlay,
  onPause,
  onSeek,
  onSkip,
  onPrevious,
  onReplay,
  onVoteSkip,
}: PlaybackControlsProps) {
  const [displayPosMs, setDisplayPosMs] = useState(0);
  const [adapterDurationMs, setAdapterDurationMs] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [dragPosMs, setDragPosMs] = useState(0);
  const [volume, setVolume] = useState(85);
  const [muted, setMuted] = useState(false);

  useEffect(() => {
    const updatePosition = () => {
      if (!playback || !playback.currentTrack) {
        setDisplayPosMs(0);
        setAdapterDurationMs(0);
        return;
      }
      if (!isDragging) {
        setDisplayPosMs(computeExpectedPositionMs(playback, getEstimatedServerNow()));
      }
      if (playerAdapter) {
        const secs = playerAdapter.getDurationSeconds();
        if (Number.isFinite(secs) && secs > 0) {
          setAdapterDurationMs(Math.round(secs * 1000));
        }
      }
    };

    updatePosition();
    const id = window.setInterval(updatePosition, 250);
    return () => window.clearInterval(id);
  }, [playback, isDragging, getEstimatedServerNow, playerAdapter]);

  const track = playback?.currentTrack ?? null;
  const trackDurationMs = track?.durationMs && track.durationMs > 0 ? track.durationMs : 0;
  const durationMs = trackDurationMs > 0 ? trackDurationMs : adapterDurationMs;
  const effectivePosMs = isDragging ? dragPosMs : displayPosMs;

  const uploadExt =
    track?.provider === 'UPLOAD'
      ? (track.providerTrackId.split('.').pop()?.toUpperCase() ?? 'FILE')
      : null;
  const isUploadedVideo = uploadExt === 'MP4' || uploadExt === 'WEBM';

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
        ) : uploadExt ? (
          <div className="h-14 w-14 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center justify-center shrink-0">
            {isUploadedVideo ? <Film className="h-6 w-6" /> : <Music className="h-6 w-6" />}
          </div>
        ) : (
          <div className="h-14 w-14 rounded-xl bg-white/[0.05] border border-white/[0.08] shrink-0" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <span className="truncate text-base font-semibold text-white">
              {track ? track.title : 'Waiting for a track'}
            </span>
            {uploadExt && (
              <span className="shrink-0 rounded bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                {uploadExt}
              </span>
            )}
            {isHostOnlyMode && (
              <span className="shrink-0 rounded bg-amber-500/15 border border-amber-500/30 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                Host Only
              </span>
            )}
          </div>
          <div className="truncate text-xs sm:text-sm text-zinc-400">
            {track ? track.artist : 'Add or upload a song from the queue panel'}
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
            if (!canControl) return;
            setIsDragging(true);
            setDragPosMs(displayPosMs);
          }}
          onTouchStart={() => {
            if (!canControl) return;
            setIsDragging(true);
            setDragPosMs(displayPosMs);
          }}
          onChange={(e) => {
            if (!canControl) return;
            setDragPosMs(Number(e.target.value));
          }}
          onMouseUp={(e) => {
            if (!canControl) return;
            setIsDragging(false);
            onSeek(Number((e.target as HTMLInputElement).value));
          }}
          onTouchEnd={() => {
            if (!canControl) return;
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
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-center sm:justify-start gap-1.5 sm:gap-2">
          <button
            type="button"
            disabled={!track || !canControl}
            onClick={() => (onPrevious ? onPrevious() : onSeek(0))}
            aria-label="Back"
            title={canControl ? 'Previous track' : 'Host-only playback control'}
            className="inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] text-zinc-200 hover:text-white transition disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <SkipBack className="h-4 w-4" />
          </button>

          <button
            type="button"
            disabled={!track || !canControl}
            onClick={() => (onReplay ? onReplay() : onSeek(0))}
            aria-label="Replay"
            title={canControl ? 'Replay from start' : 'Host-only playback control'}
            className="inline-flex h-10 w-10 sm:h-9 sm:w-9 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] text-zinc-200 hover:text-white transition disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <button
            type="button"
            disabled={!track || !canControl}
            onClick={() => onSeek(Math.max(0, effectivePosMs - 10_000))}
            aria-label="Rewind 10 seconds"
            title={canControl ? 'Back 10s' : 'Host-only playback control'}
            className="inline-flex h-10 sm:h-9 items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] px-2.5 text-[11px] font-medium text-zinc-200 hover:text-white transition disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <Rewind className="h-3.5 w-3.5" />
            <span>10s</span>
          </button>

          <button
            type="button"
            disabled={!track || !canControl}
            onClick={() => (playback?.isPlaying ? onPause() : onPlay())}
            aria-label={playback?.isPlaying ? 'Pause' : 'Play'}
            title={canControl ? (playback?.isPlaying ? 'Pause' : 'Play') : 'Host-only playback control'}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition disabled:opacity-40 disabled:cursor-not-allowed shadow-lg shadow-emerald-500/15 shrink-0"
          >
            {playback?.isPlaying ? (
              <Pause className="h-5 w-5 fill-current" />
            ) : (
              <Play className="h-5 w-5 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            disabled={!track || !canControl}
            onClick={() => {
              const target =
                durationMs > 0
                  ? Math.min(durationMs, effectivePosMs + 10_000)
                  : effectivePosMs + 10_000;
              onSeek(target);
            }}
            aria-label="Fast forward 10 seconds"
            title={canControl ? 'Forward 10s' : 'Host-only playback control'}
            className="inline-flex h-10 sm:h-9 items-center gap-1 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] px-2.5 text-[11px] font-medium text-zinc-200 hover:text-white transition disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <span>10s</span>
            <FastForward className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            disabled={!track || !canSkip}
            onClick={onSkip}
            aria-label="Skip track"
            title={canSkip ? 'Skip to next track' : 'Host-only skip control'}
            className="inline-flex h-10 sm:h-9 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] px-3 text-xs font-medium text-white transition disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
          >
            <SkipForward className="h-4 w-4" />
            <span>Skip</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
          {track && canVoteSkip ? (
            <button
              type="button"
              onClick={onVoteSkip}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-medium transition whitespace-nowrap ${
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
          ) : (
            <div />
          )}

          {/* Local Volume */}
          <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end min-w-[140px]">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.06] transition shrink-0"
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
              className="w-full max-w-[140px] sm:w-24 accent-emerald-500"
            />
          </div>
        </div>
      </div>

      {!canControl && (
        <p className="text-[11px] text-zinc-400">
          {isHostOnlyMode || !canVoteSkip
            ? 'Host-only mode is active. Only the host can control playback or change songs — use chat to suggest a song.'
            : 'Host-only playback controls enabled. Use Vote Skip or chat to suggest changes.'}
        </p>
      )}
    </div>
  );
}
