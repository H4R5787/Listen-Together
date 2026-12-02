import { useEffect, useRef, useState } from 'react';
import {
  computeExpectedPositionMs,
  evaluateDrift,
  type PlaybackStateDTO,
} from '@listen-together/shared';
import { AlertCircle, Disc3, Play, RefreshCw, SkipForward, Volume2 } from 'lucide-react';
import { YouTubePlayerAdapter } from '../../services/youtubePlayer';
import { useRoomStore } from '../../stores/roomStore';

interface YouTubePlayerViewProps {
  playback: PlaybackStateDTO | null;
  getEstimatedServerNow: () => number;
  onTrackEnded: (trackId: string, stateVersion: number) => void;
  onSkipUnavailable: () => void;
  canSkip: boolean;
  onPlayerRef: (adapter: YouTubePlayerAdapter | null) => void;
}

const DRIFT_TOLERANCE_MS = Number(import.meta.env.VITE_SYNC_DRIFT_TOLERANCE_MS ?? 200);

export function YouTubePlayerView({
  playback,
  getEstimatedServerNow,
  onTrackEnded,
  onSkipUnavailable,
  canSkip,
  onPlayerRef,
}: YouTubePlayerViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const adapterRef = useRef<YouTubePlayerAdapter | null>(null);
  const loadedTrackKeyRef = useRef<string | null>(null);
  const lastSeekAtRef = useRef<number>(0);
  const driftStreakRef = useRef<number>(0);
  const endedSentRef = useRef<string | null>(null);

  const playbackRef = useRef(playback);
  playbackRef.current = playback;

  const getServerNowRef = useRef(getEstimatedServerNow);
  getServerNowRef.current = getEstimatedServerNow;

  const onTrackEndedRef = useRef(onTrackEnded);
  onTrackEndedRef.current = onTrackEnded;

  const {
    floatingReactions,
    autoplayBlocked,
    playerError,
    setAutoplayBlocked,
    setPlayerError,
    setDriftMs,
    pruneReactions,
  } = useRoomStore();

  const [playerReady, setPlayerReady] = useState(false);

  // Initialize YouTube IFrame Player once for the room view.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // Create a dedicated inner node so YT.Player replacing it with an iframe does not fight React DOM reconciliation.
    const mountNode = document.createElement('div');
    mountNode.className = 'w-full h-full';
    el.innerHTML = '';
    el.appendChild(mountNode);

    const adapter = new YouTubePlayerAdapter(mountNode, {
      onReady: () => {
        setPlayerReady(true);
      },
      onStateChange: (status) => {
        if (status === 'PLAYING') {
          setAutoplayBlocked(false);
          setPlayerError(null);
        } else if (status === 'ENDED') {
          const current = playbackRef.current;
          if (current?.currentTrackId) {
            const key = `${current.currentTrackId}:${current.stateVersion}`;
            if (endedSentRef.current !== key) {
              endedSentRef.current = key;
              onTrackEndedRef.current(current.currentTrackId, current.stateVersion);
            }
          }
        }
      },
      onError: (_code, message) => {
        setPlayerError(message);
      },
      onAutoplayBlocked: () => {
        if (playbackRef.current?.isPlaying) {
          setAutoplayBlocked(true);
        }
      },
    });

    adapterRef.current = adapter;
    onPlayerRef(adapter);

    return () => {
      onPlayerRef(null);
      adapter.destroy();
      adapterRef.current = null;
      loadedTrackKeyRef.current = null;
      setPlayerReady(false);
    };
  }, [onPlayerRef, setAutoplayBlocked, setPlayerError]);

  // React to track changes or stateVersion jumps immediately.
  useEffect(() => {
    const adapter = adapterRef.current;
    if (!adapter || !playback) return;

    if (!playback.currentTrack) {
      if (loadedTrackKeyRef.current !== null) {
        loadedTrackKeyRef.current = null;
        adapter.pause();
      }
      setDriftMs(0);
      return;
    }

    const expectedMs = computeExpectedPositionMs(playback, getServerNowRef.current());
    const trackKey = playback.currentTrack.providerTrackId;

    if (loadedTrackKeyRef.current !== trackKey) {
      loadedTrackKeyRef.current = trackKey;
      endedSentRef.current = null;
      lastSeekAtRef.current = Date.now();
      driftStreakRef.current = 0;
      adapter.loadTrack(trackKey, expectedMs / 1000, playback.isPlaying);
      return;
    }

    // Immediate play/pause/seek alignment when authoritative state updates.
    if (playback.isPlaying) {
      const actualMs = adapter.getCurrentTimeSeconds() * 1000;
      if (Math.abs(actualMs - expectedMs) > DRIFT_TOLERANCE_MS) {
        lastSeekAtRef.current = Date.now();
        adapter.seekTo(expectedMs / 1000);
      }
      if (adapter.getStatus() !== 'PLAYING' && adapter.getStatus() !== 'BUFFERING') {
        adapter.play();
      }
    } else {
      adapter.pause();
      const actualMs = adapter.getCurrentTimeSeconds() * 1000;
      if (Math.abs(actualMs - expectedMs) > 250) {
        adapter.seekTo(expectedMs / 1000);
      }
    }
  }, [playback, playerReady, setDriftMs]);

  // Continuous drift evaluation loop (500ms) + floating reaction pruning.
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const now = Date.now();
      pruneReactions(now);

      const adapter = adapterRef.current;
      const current = playbackRef.current;
      if (!adapter || !current || !current.currentTrack) return;

      const status = adapter.getStatus();
      const expectedMs = computeExpectedPositionMs(current, getServerNowRef.current());
      const actualMs = adapter.getCurrentTimeSeconds() * 1000;

      const result = evaluateDrift({
        hasTrack: true,
        isPlaying: current.isPlaying,
        isBuffering: status === 'BUFFERING',
        expectedPositionMs: expectedMs,
        actualPositionMs: actualMs,
        actualIsPlaying: status === 'PLAYING',
        currentPlaybackRate: adapter.getPlaybackRate(),
        nowMs: now,
        lastSeekAtMs: lastSeekAtRef.current,
        consecutiveDriftCount: driftStreakRef.current,
        config: {
          toleranceMs: DRIFT_TOLERANCE_MS,
          supportsFinePlaybackRate: adapter.supportsFinePlaybackRate,
        },
      });

      driftStreakRef.current = result.nextConsecutiveDriftCount;
      setDriftMs(result.driftMs);

      switch (result.action) {
        case 'PLAY_AND_SEEK':
          if (result.targetPositionMs !== undefined) {
            lastSeekAtRef.current = now;
            adapter.seekTo(result.targetPositionMs / 1000);
          }
          adapter.play();
          break;
        case 'PAUSE_AND_SYNC':
          adapter.pause();
          if (result.targetPositionMs !== undefined && Math.abs(result.driftMs) > 250) {
            lastSeekAtRef.current = now;
            adapter.seekTo(result.targetPositionMs / 1000);
          }
          break;
        case 'SEEK':
          if (result.targetPositionMs !== undefined) {
            lastSeekAtRef.current = now;
            adapter.seekTo(result.targetPositionMs / 1000);
          }
          break;
        case 'RATE_ADJUST':
        case 'RESET_RATE':
          if (result.targetRate !== undefined) {
            adapter.setPlaybackRate(result.targetRate);
          }
          break;
        case 'NONE':
          break;
      }
    }, 500);

    return () => window.clearInterval(intervalId);
  }, [pruneReactions, setDriftMs]);

  function handleUnlockAutoplay() {
    const adapter = adapterRef.current;
    const current = playbackRef.current;
    if (!adapter || !current) return;

    const expectedMs = computeExpectedPositionMs(current, getServerNowRef.current());
    lastSeekAtRef.current = Date.now();
    adapter.unMute();
    adapter.seekTo(expectedMs / 1000);
    adapter.play();
    setAutoplayBlocked(false);
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-obsidian-950 aspect-video w-full shadow-2xl">
      {/* YouTube IFrame container */}
      <div
        ref={containerRef}
        className={`h-full w-full ${playback?.currentTrack ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />

      {/* Empty Queue / Idle Artwork State */}
      {!playback?.currentTrack && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-obsidian-900 via-obsidian-950 to-emerald-950/20">
          <div className="h-16 w-16 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-400">
            <Disc3 className="h-8 w-8" />
          </div>
          <h3 className="mt-4 text-lg font-semibold text-white">No track playing yet</h3>
          <p className="mt-1.5 max-w-sm text-sm text-zinc-400">
            Search for a song or paste a YouTube link in the queue panel to start listening together.
          </p>
        </div>
      )}

      {/* Floating Emoji Reactions */}
      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-end px-6 gap-2 overflow-hidden">
        {floatingReactions.map((r) => (
          <div
            key={r.id}
            className="animate-float-up flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/10 px-2.5 py-1 text-sm shadow-lg"
          >
            <span className="text-base">{r.emoji}</span>
            <span className="text-[11px] font-medium text-zinc-200">{r.senderName}</span>
          </div>
        ))}
      </div>

      {/* Browser Autoplay Restriction Banner */}
      {autoplayBlocked && playback?.currentTrack && playback.isPlaying && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/75 backdrop-blur-md p-6 text-center">
          <div className="h-12 w-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <Volume2 className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-white">
            Browser paused autoplay
          </h3>
          <p className="mt-1 max-w-sm text-xs text-zinc-300">
            Your browser requires a click before starting audio playback. Click below to jump right
            to the live room position.
          </p>
          <button
            type="button"
            onClick={handleUnlockAutoplay}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition shadow-lg"
          >
            <Play className="h-4 w-4 fill-current" />
            Join Audio & Sync
          </button>
        </div>
      )}

      {/* Video Unavailable / Non-Embeddable Error Banner */}
      {playerError && playback?.currentTrack && (
        <div className="absolute inset-x-4 bottom-4 z-30 rounded-xl border border-rose-500/40 bg-obsidian-900/95 backdrop-blur-md p-4 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-5 w-5 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="text-sm font-semibold text-white">Track playback failed</div>
                <div className="text-xs text-zinc-300 mt-0.5">{playerError}</div>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setPlayerError(null);
                  const current = playbackRef.current;
                  if (current?.currentTrack && adapterRef.current) {
                    const expectedMs = computeExpectedPositionMs(current, getServerNowRef.current());
                    adapterRef.current.loadTrack(
                      current.currentTrack.providerTrackId,
                      expectedMs / 1000,
                      current.isPlaying,
                    );
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] px-3 py-1.5 text-xs font-medium text-white transition"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Retry
              </button>
              {canSkip && (
                <button
                  type="button"
                  onClick={onSkipUnavailable}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500 hover:bg-rose-400 px-3 py-1.5 text-xs font-semibold text-white transition"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  Skip Track
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
