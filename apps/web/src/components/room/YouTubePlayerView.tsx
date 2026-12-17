import { useCallback, useEffect, useRef, useState } from 'react';
import {
  computeExpectedPositionMs,
  evaluateDrift,
  type PlaybackStateDTO,
} from '@listen-together/shared';
import {
  AlertCircle,
  Disc3,
  Film,
  Music,
  Play,
  RefreshCw,
  SkipForward,
  Volume2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { HtmlMediaPlayerAdapter } from '../../services/htmlMediaPlayer';
import type { PlayerAdapter } from '../../services/playerAdapter';
import { YouTubePlayerAdapter } from '../../services/youtubePlayer';
import { useRoomStore } from '../../stores/roomStore';

interface YouTubePlayerViewProps {
  playback: PlaybackStateDTO | null;
  getEstimatedServerNow: () => number;
  onTrackEnded: (trackId: string, stateVersion: number) => void;
  onSkipUnavailable: () => void;
  canSkip: boolean;
  canControl?: boolean;
  onPlay?: () => void;
  onPause?: () => void;
  onPlayerRef: (adapter: PlayerAdapter | null) => void;
}

const DRIFT_TOLERANCE_MS = Number(import.meta.env.VITE_SYNC_DRIFT_TOLERANCE_MS ?? 200);

function inferKindFromTrackId(providerTrackId: string): 'audio' | 'video' {
  const lower = providerTrackId.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.webm')) return 'video';
  return 'audio';
}

function getFormatLabel(providerTrackId: string): string {
  const dot = providerTrackId.lastIndexOf('.');
  if (dot >= 0 && dot < providerTrackId.length - 1) {
    return providerTrackId.slice(dot + 1).toUpperCase();
  }
  return 'MEDIA';
}

export function YouTubePlayerView({
  playback,
  getEstimatedServerNow,
  onTrackEnded,
  onSkipUnavailable,
  canSkip,
  canControl = false,
  onPlay,
  onPause,
  onPlayerRef,
}: YouTubePlayerViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mediaElRef = useRef<HTMLVideoElement | null>(null);
  const ytAdapterRef = useRef<YouTubePlayerAdapter | null>(null);
  const htmlAdapterRef = useRef<HtmlMediaPlayerAdapter | null>(null);
  const activeAdapterRef = useRef<PlayerAdapter | null>(null);

  const loadedTrackKeyRef = useRef<string | null>(null);
  const loadedUploadStreamKeyRef = useRef<string | null>(null);
  const mediaFetchSeqRef = useRef(0);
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
    autoplayBlocked,
    playerError,
    setAutoplayBlocked,
    setPlayerError,
    setDriftMs,
  } = useRoomStore();

  const [playerReady, setPlayerReady] = useState(false);
  const [uploadKind, setUploadKind] = useState<'audio' | 'video'>('audio');

  const createCallbacks = useCallback(
    () => ({
      onReady: () => {
        setPlayerReady(true);
      },
      onStateChange: (status: string) => {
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
      onError: (_code: number, message: string) => {
        setPlayerError(message);
      },
      onAutoplayBlocked: () => {
        if (playbackRef.current?.isPlaying) {
          setAutoplayBlocked(true);
        }
      },
    }),
    [setAutoplayBlocked, setPlayerError],
  );

  // Initialize YouTube and HTML5 Media adapters once for the room view.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    // Create a dedicated inner node so YT.Player replacing it with an iframe does not fight React DOM reconciliation.
    const mountNode = document.createElement('div');
    mountNode.className = 'w-full h-full';
    el.innerHTML = '';
    el.appendChild(mountNode);

    const ytAdapter = new YouTubePlayerAdapter(mountNode, createCallbacks());
    const htmlAdapter = new HtmlMediaPlayerAdapter(createCallbacks());
    if (mediaElRef.current) {
      htmlAdapter.attachElement(mediaElRef.current);
    }

    ytAdapterRef.current = ytAdapter;
    htmlAdapterRef.current = htmlAdapter;
    activeAdapterRef.current = ytAdapter;
    onPlayerRef(ytAdapter);

    return () => {
      mediaFetchSeqRef.current += 1;
      onPlayerRef(null);
      ytAdapter.destroy();
      htmlAdapter.destroy();
      ytAdapterRef.current = null;
      htmlAdapterRef.current = null;
      activeAdapterRef.current = null;
      loadedTrackKeyRef.current = null;
      loadedUploadStreamKeyRef.current = null;
      setPlayerReady(false);
    };
  }, [createCallbacks, onPlayerRef]);

  const attachMediaElement = useCallback((el: HTMLVideoElement | null) => {
    mediaElRef.current = el;
    if (htmlAdapterRef.current) {
      htmlAdapterRef.current.attachElement(el);
    }
  }, []);

  // React to track changes or stateVersion jumps immediately.
  useEffect(() => {
    const ytAdapter = ytAdapterRef.current;
    const htmlAdapter = htmlAdapterRef.current;
    if (!ytAdapter || !htmlAdapter || !playback) return;

    if (!playback.currentTrack) {
      mediaFetchSeqRef.current += 1;
      if (loadedTrackKeyRef.current !== null) {
        loadedTrackKeyRef.current = null;
        loadedUploadStreamKeyRef.current = null;
        ytAdapter.pause();
        htmlAdapter.clearSource();
      }
      activeAdapterRef.current = ytAdapter;
      onPlayerRef(ytAdapter);
      setDriftMs(0);
      return;
    }

    const track = playback.currentTrack;
    const expectedMs = computeExpectedPositionMs(playback, getServerNowRef.current());
    const trackKey = `${track.provider}:${track.providerTrackId}`;

    if (track.provider === 'UPLOAD') {
      ytAdapter.pause();
      activeAdapterRef.current = htmlAdapter;
      onPlayerRef(htmlAdapter);

      if (loadedTrackKeyRef.current !== trackKey) {
        loadedTrackKeyRef.current = trackKey;
        loadedUploadStreamKeyRef.current = null;
        endedSentRef.current = null;
        lastSeekAtRef.current = Date.now();
        driftStreakRef.current = 0;
        setPlayerError(null);
        setUploadKind(inferKindFromTrackId(track.providerTrackId));

        const seq = ++mediaFetchSeqRef.current;
        void api
          .getRoomMediaUrl(playback.roomId, track.providerTrackId)
          .then((res) => {
            if (mediaFetchSeqRef.current !== seq) return;
            const latest = playbackRef.current ?? playback;
            if (
              !latest.currentTrack ||
              latest.currentTrack.provider !== 'UPLOAD' ||
              latest.currentTrack.providerTrackId !== track.providerTrackId
            ) {
              return;
            }
            loadedUploadStreamKeyRef.current = trackKey;
            setUploadKind(res.kind);
            const posMs = computeExpectedPositionMs(latest, getServerNowRef.current());
            lastSeekAtRef.current = Date.now();
            htmlAdapter.loadTrack(res.streamUrl, posMs / 1000, latest.isPlaying);
          })
          .catch((err) => {
            if (mediaFetchSeqRef.current !== seq) return;
            setPlayerError(
              err instanceof Error ? err.message : 'Unable to load uploaded media file.',
            );
          });
        return;
      }

      // Only issue immediate play/pause/seek once the signed stream has been loaded.
      if (loadedUploadStreamKeyRef.current !== trackKey) {
        return;
      }

      if (playback.isPlaying) {
        const actualMs = htmlAdapter.getCurrentTimeSeconds() * 1000;
        if (Math.abs(actualMs - expectedMs) > DRIFT_TOLERANCE_MS) {
          lastSeekAtRef.current = Date.now();
          htmlAdapter.seekTo(expectedMs / 1000);
        }
        if (htmlAdapter.getStatus() !== 'PLAYING' && htmlAdapter.getStatus() !== 'BUFFERING') {
          htmlAdapter.play();
        }
      } else {
        htmlAdapter.pause();
        const actualMs = htmlAdapter.getCurrentTimeSeconds() * 1000;
        if (Math.abs(actualMs - expectedMs) > 250) {
          htmlAdapter.seekTo(expectedMs / 1000);
        }
      }
      return;
    }

    // YouTube playback branch
    mediaFetchSeqRef.current += 1;
    if (loadedUploadStreamKeyRef.current !== null) {
      loadedUploadStreamKeyRef.current = null;
      htmlAdapter.clearSource();
    }
    activeAdapterRef.current = ytAdapter;
    onPlayerRef(ytAdapter);

    if (loadedTrackKeyRef.current !== trackKey) {
      loadedTrackKeyRef.current = trackKey;
      endedSentRef.current = null;
      lastSeekAtRef.current = Date.now();
      driftStreakRef.current = 0;
      ytAdapter.loadTrack(track.providerTrackId, expectedMs / 1000, playback.isPlaying);
      return;
    }

    // Immediate play/pause/seek alignment when authoritative state updates.
    if (playback.isPlaying) {
      const actualMs = ytAdapter.getCurrentTimeSeconds() * 1000;
      if (Math.abs(actualMs - expectedMs) > DRIFT_TOLERANCE_MS) {
        lastSeekAtRef.current = Date.now();
        ytAdapter.seekTo(expectedMs / 1000);
      }
      if (ytAdapter.getStatus() !== 'PLAYING' && ytAdapter.getStatus() !== 'BUFFERING') {
        ytAdapter.play();
      }
    } else {
      ytAdapter.pause();
      const actualMs = ytAdapter.getCurrentTimeSeconds() * 1000;
      if (Math.abs(actualMs - expectedMs) > 250) {
        ytAdapter.seekTo(expectedMs / 1000);
      }
    }
  }, [playback, playerReady, onPlayerRef, setDriftMs, setPlayerError]);

  // Continuous drift evaluation loop (500ms).
  useEffect(() => {
    const intervalId = window.setInterval(() => {
      const now = Date.now();

      const adapter = activeAdapterRef.current;
      const current = playbackRef.current;
      if (!adapter || !current || !current.currentTrack) return;

      if (current.currentTrack.provider === 'UPLOAD') {
        const key = `${current.currentTrack.provider}:${current.currentTrack.providerTrackId}`;
        if (loadedUploadStreamKeyRef.current !== key) return;
      }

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
  }, [setDriftMs]);

  function handleUnlockAutoplay() {
    const adapter = activeAdapterRef.current;
    const current = playbackRef.current;
    if (!adapter || !current) return;

    const expectedMs = computeExpectedPositionMs(current, getServerNowRef.current());
    lastSeekAtRef.current = Date.now();
    adapter.unMute();
    adapter.seekTo(expectedMs / 1000);
    adapter.play();
    setAutoplayBlocked(false);
  }

  function handleRetry() {
    setPlayerError(null);
    const current = playbackRef.current;
    if (!current?.currentTrack) return;

    if (current.currentTrack.provider === 'UPLOAD') {
      const track = current.currentTrack;
      const htmlAdapter = htmlAdapterRef.current;
      if (!htmlAdapter) return;
      const seq = ++mediaFetchSeqRef.current;
      void api
        .getRoomMediaUrl(current.roomId, track.providerTrackId)
        .then((res) => {
          if (mediaFetchSeqRef.current !== seq) return;
          const latest = playbackRef.current ?? current;
          loadedUploadStreamKeyRef.current = `${track.provider}:${track.providerTrackId}`;
          setUploadKind(res.kind);
          const expectedMs = computeExpectedPositionMs(latest, getServerNowRef.current());
          htmlAdapter.loadTrack(res.streamUrl, expectedMs / 1000, latest.isPlaying);
        })
        .catch((err) => {
          if (mediaFetchSeqRef.current !== seq) return;
          setPlayerError(
            err instanceof Error ? err.message : 'Unable to load uploaded media file.',
          );
        });
      return;
    }

    if (ytAdapterRef.current) {
      const expectedMs = computeExpectedPositionMs(current, getServerNowRef.current());
      ytAdapterRef.current.loadTrack(
        current.currentTrack.providerTrackId,
        expectedMs / 1000,
        current.isPlaying,
      );
    }
  }

  const currentTrack = playback?.currentTrack ?? null;
  const isUploadedTrack = currentTrack?.provider === 'UPLOAD';
  const isYouTubeTrack = currentTrack?.provider === 'YOUTUBE';

  const showVideoShield =
    Boolean(currentTrack) &&
    !autoplayBlocked &&
    !playerError &&
    (isYouTubeTrack || (isUploadedTrack && uploadKind === 'video'));

  function handleVideoScreenClick() {
    if (!currentTrack || !canControl) return;
    if (playback?.isPlaying) {
      onPause?.();
    } else {
      onPlay?.();
    }
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-white/[0.08] bg-obsidian-950 aspect-video w-full shadow-2xl">
      {/* YouTube IFrame container — pointer-events-none prevents YouTube's hover bar, share, logo, settings, and native scrub/pause UI */}
      <div
        ref={containerRef}
        className={`h-full w-full pointer-events-none select-none ${
          isYouTubeTrack ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Uploaded Media HTML5 Player (handles MP4/WebM video and MP3/WAV/OGG/M4A audio) */}
      <video
        ref={attachMediaElement}
        playsInline
        preload="metadata"
        className={`pointer-events-none select-none absolute inset-0 h-full w-full bg-black object-contain ${
          isUploadedTrack && uploadKind === 'video'
            ? 'opacity-100'
            : 'opacity-0'
        }`}
      />

      {/* Uploaded Audio Stage */}
      {isUploadedTrack && uploadKind === 'audio' && currentTrack && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-obsidian-900 via-obsidian-950 to-emerald-950/35">
          <div
            className={`h-16 w-16 rounded-2xl border flex items-center justify-center transition ${
              playback?.isPlaying
                ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300 shadow-lg shadow-emerald-500/20'
                : 'bg-white/[0.05] border-white/[0.1] text-zinc-300'
            }`}
          >
            <Music className="h-8 w-8" />
          </div>
          <span className="mt-3 inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-semibold tracking-wider text-emerald-300">
            UPLOADED {getFormatLabel(currentTrack.providerTrackId)}
          </span>
          <h3 className="mt-2.5 max-w-md truncate text-base sm:text-lg font-semibold text-white">
            {currentTrack.title}
          </h3>
          <p className="mt-1 max-w-sm truncate text-xs sm:text-sm text-zinc-400">
            {currentTrack.artist}
          </p>
        </div>
      )}

      {/* Clean interaction shield over video: keeps YouTube chrome hidden and routes clicks to synced room play/pause */}
      {showVideoShield && (
        <button
          type="button"
          onClick={handleVideoScreenClick}
          disabled={!canControl}
          aria-label={
            canControl
              ? playback?.isPlaying
                ? 'Pause video'
                : 'Play video'
              : 'Synced room video'
          }
          className={`absolute inset-0 z-10 flex items-center justify-center transition focus:outline-none ${
            !playback?.isPlaying && isYouTubeTrack
              ? 'bg-black/45 backdrop-blur-[1px]'
              : 'bg-transparent'
          } ${canControl ? 'cursor-pointer' : 'cursor-default'}`}
        >
          {!playback?.isPlaying && isYouTubeTrack && (
            <span className="inline-flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-black/70 text-white shadow-xl transition hover:scale-105">
              <Play className="h-6 w-6 fill-current ml-0.5" />
            </span>
          )}
        </button>
      )}

      {/* Subtle format badge for uploaded video */}
      {isUploadedTrack && uploadKind === 'video' && currentTrack && (
        <div className="pointer-events-none absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded-full border border-white/[0.12] bg-black/65 backdrop-blur-md px-2.5 py-1 text-[10px] font-medium text-zinc-200">
          <Film className="h-3 w-3 text-emerald-400" />
          <span>{getFormatLabel(currentTrack.providerTrackId)} Video</span>
        </div>
      )}

      {/* Empty Queue / Idle Artwork State */}
      {!currentTrack && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-gradient-to-br from-obsidian-900 via-obsidian-950 to-emerald-950/20">
          <div className="h-16 w-16 rounded-2xl bg-white/[0.04] border border-white/[0.08] flex items-center justify-center text-zinc-400">
            <Disc3 className="h-8 w-8" />
          </div>
          <h3 className="mt-4 text-lg font-semibold text-white">No track playing yet</h3>
          <p className="mt-1.5 max-w-sm text-sm text-zinc-400">
            Search for a song, paste a YouTube link, or upload an MP3/MP4 file in the queue panel to start listening together.
          </p>
        </div>
      )}

      {/* Browser Autoplay Restriction Banner */}
      {autoplayBlocked && currentTrack && playback?.isPlaying && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/75 backdrop-blur-md p-6 text-center">
          <div className="h-12 w-12 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
            <Volume2 className="h-6 w-6" />
          </div>
          <h3 className="mt-3 text-base font-semibold text-white">
            Browser paused autoplay
          </h3>
          <p className="mt-1 max-w-sm text-xs text-zinc-300">
            Your browser requires a click before starting playback. Click below to jump right to the
            live room position.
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

      {/* Video Unavailable / Playback Error Banner */}
      {playerError && currentTrack && (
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
                onClick={handleRetry}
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

