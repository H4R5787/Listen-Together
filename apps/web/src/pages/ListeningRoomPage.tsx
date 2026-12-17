import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  canControlPlayback,
  canSkipDirectly,
  canVoteSkip,
  isHostOnlyMode,
  type MusicSearchResult,
  type ParticipantRole,
} from '@listen-together/shared';
import {
  AlertTriangle,
  Film,
  Headphones,
  ListMusic,
  LogOut,
  MessageSquare,
  Music,
  Radio,
  Settings,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { ChatPanel } from '../components/room/ChatPanel';
import { FloatingReactionsOverlay } from '../components/room/FloatingReactionsOverlay';
import { InviteModal } from '../components/room/InviteModal';
import { ParticipantsPanel } from '../components/room/ParticipantsPanel';
import { PlaybackControls } from '../components/room/PlaybackControls';
import { RoomSettingsModal } from '../components/room/RoomSettingsModal';
import { SearchAndQueuePanel } from '../components/room/SearchAndQueuePanel';
import { SyncStatusBadge } from '../components/room/SyncStatusBadge';
import { YouTubePlayerView } from '../components/room/YouTubePlayerView';
import { useRoomSocket } from '../hooks/useRoomSocket';
import { api, ApiError } from '../lib/api';
import type { PlayerAdapter } from '../services/playerAdapter';
import { useAuthStore } from '../stores/authStore';
import { useFirebaseAuthStore } from '../stores/firebaseAuthStore';
import { useRoomStore } from '../stores/roomStore';

type MobileTab = 'player' | 'queue' | 'social';

export function ListeningRoomPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const location = useLocation();
  const navigate = useNavigate();

  const user = useAuthStore((s) => s.user);
  const token = useAuthStore((s) => s.token);
  const setSession = useAuthStore((s) => s.setSession);
  const firebaseUser = useFirebaseAuthStore((s) => s.firebaseUser);
  const isRegisteredAccount = Boolean(firebaseUser) || Boolean(user && !user.isGuest);
  const initialTracksRef = useRef<MusicSearchResult[] | null>(
    (location.state as { initialTracks?: MusicSearchResult[] } | null)?.initialTracks ?? null,
  );

  const {
    room,
    participants,
    playback,
    queue,
    playedTracks,
    voteSkip,
    messages,
    connectionStatus,
    clockOffsetMs,
    rttMs,
    driftMs,
    roomClosedReason,
    actionError,
    setRoom,
    setActionError,
    resetRoom,
  } = useRoomStore();

  const [accessChecked, setAccessChecked] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [needsInviteCode, setNeedsInviteCode] = useState(false);
  const [guestName, setGuestName] = useState(user?.displayName ?? '');
  const [inviteInput, setInviteInput] = useState('');
  const [gateError, setGateError] = useState<string | null>(null);
  const [joiningGate, setJoiningGate] = useState(false);

  const [mobileTab, setMobileTab] = useState<MobileTab>('player');
  const [inviteOpen, setInviteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [playerAdapter, setPlayerAdapter] = useState<PlayerAdapter | null>(null);

  const handlePlayerRef = useCallback((adapter: PlayerAdapter | null) => {
    setPlayerAdapter(adapter);
  }, []);

  // Ensure user has a valid session and room membership before opening Socket.IO.
  useEffect(() => {
    let cancelled = false;

    async function verifyAccess() {
      if (!roomId) return;
      if (!user || !token) {
        setNeedsOnboarding(true);
        setAccessChecked(true);
        return;
      }

      try {
        await api.joinRoomById(roomId);
        if (!cancelled) {
          setNeedsOnboarding(false);
          setNeedsInviteCode(false);
          setAccessChecked(true);
        }
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.code === 'INVALID_INVITE_CODE') {
          setNeedsInviteCode(true);
          setNeedsOnboarding(false);
        } else if (err instanceof ApiError && err.code === 'NAME_TAKEN') {
          setNeedsOnboarding(true);
          setGateError(err.message);
        } else if (err instanceof ApiError && err.status === 401) {
          setNeedsOnboarding(true);
        } else {
          setGateError(err instanceof Error ? err.message : 'Unable to enter room');
        }
        setAccessChecked(true);
      }
    }

    void verifyAccess();
    return () => {
      cancelled = true;
    };
  }, [roomId, user, token]);

  useEffect(() => {
    return () => {
      resetRoom();
    };
  }, [resetRoom]);

  const socketReady = accessChecked && !needsOnboarding && !needsInviteCode && !gateError;

  const {
    getEstimatedServerNow,
    play,
    pause,
    seek,
    skip,
    previous,
    replay,
    notifyTrackEnded,
    addTrack,
    removeQueueItem,
    reorderQueueItem,
    voteSkip: emitVoteSkip,
    sendChat,
    sendSticker,
    sendReaction,
    requestSync,
    leaveRoomSocket,
  } = useRoomSocket(socketReady ? roomId : undefined);

  useEffect(() => {
    if (!socketReady || connectionStatus !== 'connected' || !initialTracksRef.current?.length) {
      return;
    }
    const tracksToQueue = initialTracksRef.current;
    initialTracksRef.current = null;
    void (async () => {
      for (const track of tracksToQueue) {
        await addTrack(track);
      }
    })();
  }, [socketReady, connectionStatus, addTrack]);

  async function handleGateSubmit(e: FormEvent) {
    e.preventDefault();
    if (!roomId) return;

    const trimmedName = guestName.trim();
    if ((!user || needsOnboarding) && !trimmedName) {
      setGateError('Please enter your display name.');
      return;
    }

    setJoiningGate(true);
    setGateError(null);
    try {
      if (!user || !token) {
        const res = await api.createGuestSession(trimmedName || 'Listener');
        setSession(res.user, res.token);
      } else if (trimmedName && user.displayName !== trimmedName) {
        const res = user.isGuest
          ? await api.createGuestSession(trimmedName)
          : await api.updateProfileDisplayName(trimmedName);
        setSession(res.user, res.token);
      }

      await api.joinRoomById(roomId, inviteInput.trim() || undefined);
      setNeedsOnboarding(false);
      setNeedsInviteCode(false);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'INVALID_INVITE_CODE') {
        setNeedsInviteCode(true);
      } else if (err instanceof ApiError && err.code === 'NAME_TAKEN') {
        setNeedsOnboarding(true);
      }
      setGateError(err instanceof Error ? err.message : 'Could not join room');
    } finally {
      setJoiningGate(false);
    }
  }

  async function handleConfirmLeave() {
    leaveRoomSocket();
    if (roomId) {
      await api.leaveRoom(roomId).catch(() => undefined);
    }
    setLeaveConfirmOpen(false);
    navigate('/');
  }

  async function handleSuggestTrack(track: MusicSearchResult): Promise<boolean> {
    const label = `${track.title} — ${track.artist}`;
    const url = `https://youtu.be/${track.providerTrackId}`;
    return sendChat(`🎵 Song suggestion: ${label} (${url})`);
  }

  async function handleQueueSuggestedUrl(url: string): Promise<boolean> {
    try {
      const resolved = await api.resolveMusicUrl(url);
      return await addTrack(resolved.track);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not queue suggested track');
      return false;
    }
  }

  // Gate screen: guest name / private room invite code / closed room
  if (!accessChecked) {
    return (
      <div className="min-h-screen bg-obsidian-950 flex items-center justify-center text-sm text-zinc-400">
        Connecting to listening room...
      </div>
    );
  }

  if (needsOnboarding || needsInviteCode || (gateError && !room)) {
    return (
      <div className="min-h-screen bg-obsidian-950 flex items-center justify-center p-4">
        <div className="glass-surface w-full max-w-md rounded-3xl p-6 sm:p-8">
          <div className="flex items-center gap-2.5 text-emerald-400">
            <Headphones className="h-5 w-5" />
            <span className="text-sm font-semibold">Listen Together</span>
          </div>
          <h1 className="mt-4 text-xl font-bold text-white">
            {needsInviteCode ? 'Private Room Access' : 'Enter Listening Room'}
          </h1>
          <p className="mt-1.5 text-sm text-zinc-400">
            {needsInviteCode
              ? 'This room is private. Enter the invite code to join.'
              : 'Pick a display name so friends know who is listening.'}
          </p>

          <form onSubmit={handleGateSubmit} className="mt-6 space-y-4">
            {(!user || needsOnboarding) && (
              <div>
                <label htmlFor="gate-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Display Name
                </label>
                <input
                  id="gate-name"
                  type="text"
                  maxLength={32}
                  required
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Your name"
                  className="w-full rounded-xl bg-obsidian-900 border border-white/[0.1] px-3.5 py-2.5 text-sm text-white"
                />
              </div>
            )}

            {needsInviteCode && (
              <div>
                <label htmlFor="gate-code" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Invite Code
                </label>
                <input
                  id="gate-code"
                  type="text"
                  required
                  value={inviteInput}
                  onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                  placeholder="ABCDE-FGHIJ"
                  className="w-full rounded-xl bg-obsidian-900 border border-white/[0.1] px-3.5 py-2.5 font-mono text-sm text-white"
                />
              </div>
            )}

            {gateError && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {gateError}
              </div>
            )}

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => navigate('/')}
                className="rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 py-2.5 text-sm text-zinc-300 hover:text-white"
              >
                Home
              </button>
              <button
                type="submit"
                disabled={joiningGate}
                className="flex-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition disabled:opacity-50"
              >
                {joiningGate ? 'Joining...' : 'Join Room'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  if (roomClosedReason) {
    return (
      <div className="min-h-screen bg-obsidian-950 flex items-center justify-center p-4">
        <div className="glass-surface max-w-md w-full rounded-3xl p-8 text-center">
          <AlertTriangle className="h-10 w-10 text-amber-400 mx-auto" />
          <h1 className="mt-4 text-xl font-bold text-white">Room Closed</h1>
          <p className="mt-2 text-sm text-zinc-400">{roomClosedReason}</p>
          <button
            type="button"
            onClick={() => navigate('/')}
            className="mt-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-6 py-2.5 text-sm font-semibold text-zinc-950 transition"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  if (!room || !user) {
    return (
      <div className="min-h-screen bg-obsidian-950 flex items-center justify-center text-sm text-zinc-400">
        Loading room state...
      </div>
    );
  }

  const currentParticipant = participants.find((p) => p.userId === user.id);
  const role: ParticipantRole =
    room.ownerId === user.id || currentParticipant?.role === 'HOST'
      ? 'HOST'
      : 'PARTICIPANT';
  const isHost = role === 'HOST';
  const hostOnly = isHostOnlyMode(room);
  const canControl = canControlPlayback(role, room);
  const canSkip = canSkipDirectly(role, room);
  const voteSkipAllowed = canVoteSkip(role, room);

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100 flex flex-col pb-16 lg:pb-0">
      <FloatingReactionsOverlay />
      {/* Top Room Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-obsidian-950/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 shrink-0">
              <Headphones className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="truncate text-sm sm:text-base font-semibold text-white">
                  {room.name}
                </h1>
                <span className="hidden sm:inline-flex rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-zinc-300">
                  {room.privacy === 'PRIVATE' ? 'Private' : 'Unlisted'}
                </span>
                {hostOnly && (
                  <span className="inline-flex rounded-full border border-amber-500/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300 shrink-0">
                    Host Only
                  </span>
                )}
              </div>
              {participants.length > 0 && (
                <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 truncate max-w-[240px] sm:max-w-[460px]">
                  <Users className="h-3 w-3 text-emerald-400 shrink-0" />
                  <span className="truncate">
                    {participants
                      .map((p) => (p.role === 'HOST' ? `${p.displayName} (Host)` : p.displayName))
                      .join(', ')}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <SyncStatusBadge
              connectionStatus={connectionStatus}
              driftMs={driftMs}
              rttMs={rttMs}
              clockOffsetMs={clockOffsetMs}
              onResync={requestSync}
            />

            <button
              type="button"
              onClick={() => setInviteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition"
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Invite</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label="Room settings"
              className="rounded-xl border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.1] p-2 text-zinc-300 hover:text-white transition"
            >
              <Settings className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setLeaveConfirmOpen(true)}
              aria-label="Leave room"
              className="rounded-xl border border-white/[0.08] bg-white/[0.04] hover:bg-rose-500/15 hover:border-rose-500/30 p-2 text-zinc-300 hover:text-rose-300 transition"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Action Error Toast */}
      {actionError && (
        <div className="mx-auto mt-3 w-full max-w-[1440px] px-4 sm:px-6">
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            <span>{actionError}</span>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-rose-300 hover:text-white"
              aria-label="Dismiss error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Responsive Workspace */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 grid gap-5 lg:grid-cols-12">
        {/* Left/Main: Player + Controls */}
        <section
          className={`lg:col-span-7 xl:col-span-5 space-y-4 ${
            mobileTab === 'player' ? 'block' : 'hidden lg:block'
          }`}
        >
          <YouTubePlayerView
            playback={playback}
            getEstimatedServerNow={getEstimatedServerNow}
            onTrackEnded={notifyTrackEnded}
            onSkipUnavailable={skip}
            canSkip={canSkip}
            canControl={canControl}
            onPlay={play}
            onPause={pause}
            onPlayerRef={handlePlayerRef}
          />
          <PlaybackControls
            playback={playback}
            voteSkip={voteSkip}
            currentUserId={user.id}
            canControl={canControl}
            canSkip={canSkip}
            canVoteSkip={voteSkipAllowed}
            isHostOnlyMode={hostOnly}
            isVoteSkipMode={room.queueMode === 'VOTE_SKIP'}
            getEstimatedServerNow={getEstimatedServerNow}
            playerAdapter={playerAdapter}
            onPlay={play}
            onPause={pause}
            onSeek={seek}
            onSkip={skip}
            onPrevious={previous}
            onReplay={replay}
            onVoteSkip={emitVoteSkip}
          />

          {(playedTracks.length > 0 || playback?.currentTrack || queue.length > 0) && (
            <div className="glass-surface rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  Songs in Room
                </span>
                <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-mono text-zinc-300">
                  {playedTracks.length + (playback?.currentTrack ? 1 : 0) + queue.length}
                </span>
              </div>

              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                {playedTracks.map((item) => {
                  const ext =
                    item.track.provider === 'UPLOAD'
                      ? (item.track.providerTrackId.split('.').pop()?.toUpperCase() ?? 'FILE')
                      : null;
                  const isVid = ext === 'MP4' || ext === 'WEBM';
                  return (
                    <div
                      key={`left-played-${item.id}`}
                      className="flex items-center gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.015] p-2 opacity-75"
                    >
                      {item.track.artworkUrl ? (
                        <img
                          src={item.track.artworkUrl}
                          alt={item.track.title}
                          className="h-9 w-9 rounded-lg object-cover shrink-0"
                        />
                      ) : ext ? (
                        <div className="h-9 w-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center justify-center shrink-0">
                          {isVid ? <Film className="h-4 w-4" /> : <Music className="h-4 w-4" />}
                        </div>
                      ) : (
                        <div className="h-9 w-9 rounded-lg bg-white/[0.06] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-xs font-medium text-zinc-200">
                            {item.track.title}
                          </span>
                          {ext && (
                            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
                              {ext}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-zinc-400">
                          {item.track.artist} · Played
                        </div>
                      </div>
                    </div>
                  );
                })}

                {playback?.currentTrack && (() => {
                  const track = playback.currentTrack;
                  const ext =
                    track.provider === 'UPLOAD'
                      ? (track.providerTrackId.split('.').pop()?.toUpperCase() ?? 'FILE')
                      : null;
                  const isVid = ext === 'MP4' || ext === 'WEBM';
                  return (
                    <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2">
                      {track.artworkUrl ? (
                        <img
                          src={track.artworkUrl}
                          alt={track.title}
                          className="h-9 w-9 rounded-lg object-cover shrink-0"
                        />
                      ) : ext ? (
                        <div className="h-9 w-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center justify-center shrink-0">
                          {isVid ? <Film className="h-4 w-4" /> : <Music className="h-4 w-4" />}
                        </div>
                      ) : (
                        <div className="h-9 w-9 rounded-lg bg-white/[0.06] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-xs font-semibold text-white">
                            {track.title}
                          </span>
                          {ext && (
                            <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-200">
                              {ext}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-emerald-300">
                          {track.artist} · {playback.isPlaying ? 'Now Playing' : 'Paused'}
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {queue.map((item, idx) => {
                  const ext =
                    item.track.provider === 'UPLOAD'
                      ? (item.track.providerTrackId.split('.').pop()?.toUpperCase() ?? 'FILE')
                      : null;
                  const isVid = ext === 'MP4' || ext === 'WEBM';
                  return (
                    <div
                      key={item.id}
                      className="flex items-center gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.025] p-2"
                    >
                      <span className="w-5 text-center font-mono text-[11px] text-zinc-500 shrink-0">
                        {idx + 1}
                      </span>
                      {item.track.artworkUrl ? (
                        <img
                          src={item.track.artworkUrl}
                          alt={item.track.title}
                          className="h-9 w-9 rounded-lg object-cover shrink-0"
                        />
                      ) : ext ? (
                        <div className="h-9 w-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center justify-center shrink-0">
                          {isVid ? <Film className="h-4 w-4" /> : <Music className="h-4 w-4" />}
                        </div>
                      ) : (
                        <div className="h-9 w-9 rounded-lg bg-white/[0.06] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate text-xs font-medium text-white">
                            {item.track.title}
                          </span>
                          {ext && (
                            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
                              {ext}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-zinc-400">
                          {item.track.artist} · Up Next
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        {/* Middle: Search & Queue */}
        <section
          className={`lg:col-span-5 xl:col-span-4 min-h-[520px] lg:h-[calc(100vh-120px)] flex-col ${
            mobileTab === 'queue' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <SearchAndQueuePanel
            room={room}
            role={role}
            currentUserId={user.id}
            currentTrack={playback?.currentTrack}
            isPlaying={playback?.isPlaying}
            playedTracks={playedTracks}
            queue={queue}
            canUseAccountPlaylists={isRegisteredAccount}
            onAddTrack={addTrack}
            onSuggestTrack={handleSuggestTrack}
            onRemoveItem={removeQueueItem}
            onReorderItem={reorderQueueItem}
          />
        </section>

        {/* Right: Participants & Chat */}
        <section
          className={`lg:col-span-12 xl:col-span-3 flex flex-col gap-4 lg:max-h-[calc(100vh-120px)] ${
            mobileTab === 'social' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <ParticipantsPanel
            participants={participants}
            currentUserId={user.id}
            maxParticipants={room.maxParticipants}
          />
          <ChatPanel
            messages={messages}
            currentUserId={user.id}
            isHost={isHost}
            isHostOnlyMode={hostOnly}
            onSendMessage={sendChat}
            onSendSticker={sendSticker}
            onSendReaction={sendReaction}
            onQueueSuggestedUrl={handleQueueSuggestedUrl}
          />
        </section>
      </main>

      {/* Mobile Bottom Tab Bar */}
      <nav className="fixed bottom-0 inset-x-0 z-30 lg:hidden border-t border-white/[0.08] bg-obsidian-950/95 backdrop-blur-xl grid grid-cols-3">
        <button
          type="button"
          onClick={() => setMobileTab('player')}
          className={`flex flex-col items-center justify-center py-2.5 text-[11px] font-medium ${
            mobileTab === 'player' ? 'text-emerald-400' : 'text-zinc-400'
          }`}
        >
          <Radio className="h-4 w-4 mb-0.5" />
          Player
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('queue')}
          className={`flex flex-col items-center justify-center py-2.5 text-[11px] font-medium ${
            mobileTab === 'queue' ? 'text-emerald-400' : 'text-zinc-400'
          }`}
        >
          <ListMusic className="h-4 w-4 mb-0.5" />
          Queue ({queue.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('social')}
          className={`flex flex-col items-center justify-center py-2.5 text-[11px] font-medium ${
            mobileTab === 'social' ? 'text-emerald-400' : 'text-zinc-400'
          }`}
        >
          <MessageSquare className="h-4 w-4 mb-0.5" />
          Chat & People ({participants.length})
        </button>
      </nav>

      {/* Modals */}
      <InviteModal
        open={inviteOpen}
        roomName={room.name}
        inviteCode={room.inviteCode}
        onClose={() => setInviteOpen(false)}
      />

      <RoomSettingsModal
        open={settingsOpen}
        room={room}
        participantCount={participants.length}
        isHost={isHost}
        onClose={() => setSettingsOpen(false)}
        onUpdated={(updated) => setRoom(updated)}
        onLeaveRoom={() => {
          setSettingsOpen(false);
          setLeaveConfirmOpen(true);
        }}
        onRoomClosed={() => navigate('/')}
      />

      <ConfirmDialog
        open={leaveConfirmOpen}
        title="Leave listening room?"
        description="You can rejoin anytime with the room invite link. Remaining listeners will keep playing uninterrupted."
        confirmLabel="Leave Room"
        onConfirm={handleConfirmLeave}
        onCancel={() => setLeaveConfirmOpen(false)}
      />
    </div>
  );
}
