import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock, Globe, Radio, ArrowRight, Users, ListMusic } from 'lucide-react';
import {
  DEFAULT_ROOM_PARTICIPANTS,
  MAX_ROOM_PARTICIPANTS,
  MIN_ROOM_PARTICIPANTS,
  ROOM_CAPACITY_PRESETS,
  type QueueMode,
  type RoomPrivacy,
  type SavedPlaylistDTO,
} from '@listen-together/shared';
import { Navbar } from '../components/layout/Navbar';
import { api } from '../lib/api';
import { useAuthStore } from '../stores/authStore';
import { ensureRegisteredBackendSession, useFirebaseAuthStore } from '../stores/firebaseAuthStore';

const QUEUE_MODES: Array<{ value: QueueMode; label: string; description: string }> = [
  {
    value: 'FCFS',
    label: 'First Come, First Served',
    description: 'Tracks play in the exact order they are added to the queue.',
  },
  {
    value: 'TAKE_TURNS',
    label: 'Take Turns',
    description: 'Fairly rotates turns so every participant gets songs queued up next.',
  },
  {
    value: 'VOTE_SKIP',
    label: 'Vote to Skip',
    description: 'Participants vote to skip the current track once the threshold is reached.',
  },
  {
    value: 'HOST_ONLY',
    label: 'Host Only',
    description:
      'Only the host can choose songs, play, pause, seek, or skip. Listeners can listen, chat, and suggest songs.',
  },
];

export function CreateRoomPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setSession = useAuthStore((s) => s.setSession);

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');

  useEffect(() => {
    if (user?.displayName && !displayName) {
      setDisplayName(user.displayName);
    }
  }, [user?.displayName, displayName]);
  const firebaseUser = useFirebaseAuthStore((s) => s.firebaseUser);
  const isRegisteredAccount = Boolean(firebaseUser) || Boolean(user && !user.isGuest);

  const [savedPlaylists, setSavedPlaylists] = useState<SavedPlaylistDTO[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('');
  const [roomName, setRoomName] = useState('');
  const [privacy, setPrivacy] = useState<RoomPrivacy>('PRIVATE');
  const [queueMode, setQueueMode] = useState<QueueMode>('FCFS');
  const [voteSkipThreshold, setVoteSkipThreshold] = useState(60);
  const [maxParticipants, setMaxParticipants] = useState<number>(DEFAULT_ROOM_PARTICIPANTS);
  const [allowParticipantControl, setAllowParticipantControl] = useState(true);
  const [allowParticipantQueue, setAllowParticipantQueue] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isRegisteredAccount) {
      setSavedPlaylists([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        await ensureRegisteredBackendSession();
        const res = await api.listPlaylists();
        if (!cancelled) {
          setSavedPlaylists(res.playlists);
        }
      } catch {
        // Optional helper dropdown; ignore load errors
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isRegisteredAccount]);

  const selectedPlaylist = savedPlaylists.find((p) => p.id === selectedPlaylistId) ?? null;

  function handleSelectPlaylist(playlistId: string) {
    setSelectedPlaylistId(playlistId);
    const chosen = savedPlaylists.find((p) => p.id === playlistId);
    if (!chosen) return;
    if (!roomName.trim()) {
      setRoomName(chosen.name.slice(0, 64));
    }
    if (chosen.playbackPermission === 'HOST_ONLY') {
      setQueueMode('HOST_ONLY');
      setAllowParticipantControl(false);
      setAllowParticipantQueue(false);
    } else if (queueMode === 'HOST_ONLY') {
      setQueueMode('FCFS');
      setAllowParticipantControl(true);
      setAllowParticipantQueue(true);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedRoom = roomName.trim();
    const trimmedUser = displayName.trim();

    if (!trimmedUser) {
      setError('Please enter your display name.');
      return;
    }
    if (!trimmedRoom) {
      setError('Please enter a room name.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      if (!user) {
        const authRes = await api.createGuestSession(trimmedUser);
        setSession(authRes.user, authRes.token);
      } else if (user.displayName !== trimmedUser) {
        const authRes = user.isGuest
          ? await api.createGuestSession(trimmedUser)
          : await api.updateProfileDisplayName(trimmedUser);
        setSession(authRes.user, authRes.token);
      }

      const normalizedCapacity = Math.min(
        MAX_ROOM_PARTICIPANTS,
        Math.max(MIN_ROOM_PARTICIPANTS, Number(maxParticipants) || DEFAULT_ROOM_PARTICIPANTS),
      );
      const isHostOnly = queueMode === 'HOST_ONLY';
      const { room } = await api.createRoom({
        name: trimmedRoom,
        privacy,
        queueMode,
        voteSkipThreshold,
        maxParticipants: normalizedCapacity,
        allowParticipantControl: isHostOnly ? false : allowParticipantControl,
        allowParticipantQueue: isHostOnly ? false : allowParticipantQueue,
        ...(selectedPlaylist ? { sourcePlaylistId: selectedPlaylist.id } : {}),
      });

      const initialTracks =
        selectedPlaylist?.tracks.map((item) => ({
          provider: item.track.provider,
          providerTrackId: item.track.providerTrackId,
          title: item.track.title,
          artist: item.track.artist,
          artworkUrl: item.track.artworkUrl,
          durationMs: item.track.durationMs,
          isEmbeddable: item.track.isEmbeddable,
        })) ?? [];

      navigate(
        `/room/${room.id}`,
        initialTracks.length > 0 ? { state: { initialTracks } } : undefined,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100 flex flex-col">
      <Navbar />

      <main className="flex-1 mx-auto w-full max-w-2xl px-4 py-6 sm:py-10 sm:px-6 min-w-0">
        <div className="glass-surface rounded-3xl p-5 sm:p-8 min-w-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
              <Radio className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-bold text-white">Create a Listening Room</h1>
              <p className="text-sm text-zinc-400">
                Set up your private room and invite friends with one link.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-7 space-y-6 min-w-0">
            <div className="grid gap-4 sm:grid-cols-2 min-w-0">
              <div className="min-w-0">
                <label htmlFor="create-display-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Your Display Name
                </label>
                <input
                  id="create-display-name"
                  type="text"
                  maxLength={32}
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g., Maya"
                  className="w-full min-w-0 rounded-xl bg-obsidian-900 border border-white/[0.1] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/60"
                />
              </div>

              <div className="min-w-0">
                <label htmlFor="create-room-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Room Name
                </label>
                <input
                  id="create-room-name"
                  type="text"
                  maxLength={64}
                  required
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="e.g., Late Night Lo-Fi"
                  className="w-full min-w-0 rounded-xl bg-obsidian-900 border border-white/[0.1] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/60"
                />
              </div>
            </div>

            {savedPlaylists.length > 0 && (
              <div className="min-w-0">
                <label
                  htmlFor="create-room-playlist"
                  className="flex items-center gap-1.5 text-xs font-medium text-zinc-300 mb-1.5"
                >
                  <ListMusic className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>Start from Saved Playlist (Optional)</span>
                </label>
                <select
                  id="create-room-playlist"
                  value={selectedPlaylistId}
                  onChange={(e) => handleSelectPlaylist(e.target.value)}
                  className="w-full max-w-full min-w-0 truncate rounded-xl bg-obsidian-900 border border-white/[0.1] px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-400/60"
                >
                  <option value="">Start with an empty queue</option>
                  {savedPlaylists.map((pl) => (
                    <option key={pl.id} value={pl.id}>
                      {pl.name} ({pl.trackCount} {pl.trackCount === 1 ? 'track' : 'tracks'} ·{' '}
                      {pl.playbackPermission === 'HOST_ONLY' ? 'Host Only' : 'Everyone'})
                    </option>
                  ))}
                </select>
                {selectedPlaylist && (
                  <p className="mt-1.5 text-[11px] text-zinc-400">
                    Updating this playlist&apos;s playback permissions in your profile will
                    automatically sync with this active room.
                  </p>
                )}
              </div>
            )}

            {/* Privacy */}
            <div>
              <span className="block text-xs font-medium text-zinc-300 mb-2">Room Privacy</span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPrivacy('PRIVATE')}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                    privacy === 'PRIVATE'
                      ? 'border-emerald-500/50 bg-emerald-500/10'
                      : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
                  }`}
                >
                  <Lock className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-sm font-medium text-white">Private</div>
                    <div className="text-xs text-zinc-400 mt-0.5">
                      Invite link or room code required to enter.
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setPrivacy('UNLISTED')}
                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition ${
                    privacy === 'UNLISTED'
                      ? 'border-emerald-500/50 bg-emerald-500/10'
                      : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
                  }`}
                >
                  <Globe className="h-4 w-4 text-emerald-400 mt-0.5 shrink-0" />
                  <div>
                    <div className="text-sm font-medium text-white">Unlisted</div>
                    <div className="text-xs text-zinc-400 mt-0.5">
                      Anyone with the room URL can join directly.
                    </div>
                  </div>
                </button>
              </div>
            </div>

            {/* Room Capacity */}
            <div>
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 mb-2">
                <label
                  htmlFor="create-max-participants"
                  className="flex items-center gap-1.5 text-xs font-medium text-zinc-300"
                >
                  <Users className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>Max People in Room</span>
                </label>
                <span className="text-[11px] text-zinc-400">
                  8 or 10+ recommended · changeable anytime
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {ROOM_CAPACITY_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setMaxParticipants(preset)}
                    className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                      maxParticipants === preset
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-white/[0.08] bg-white/[0.02] text-zinc-300 hover:bg-white/[0.06]'
                    }`}
                  >
                    {preset} people
                  </button>
                ))}

                <div className="flex items-center gap-2 sm:ml-auto">
                  <span className="text-xs text-zinc-400">Custom:</span>
                  <input
                    id="create-max-participants"
                    type="number"
                    min={MIN_ROOM_PARTICIPANTS}
                    max={MAX_ROOM_PARTICIPANTS}
                    value={maxParticipants}
                    onChange={(e) => setMaxParticipants(Number(e.target.value))}
                    className="w-20 rounded-xl bg-obsidian-900 border border-white/[0.1] px-3 py-2 text-center font-mono text-sm text-white focus:outline-none focus:border-emerald-400/60"
                  />
                </div>
              </div>
            </div>

            {/* Queue Mode */}
            <div>
              <span className="block text-xs font-medium text-zinc-300 mb-2">Queue Mode</span>
              <div className="space-y-2.5">
                {QUEUE_MODES.map((mode) => (
                  <button
                    key={mode.value}
                    type="button"
                    onClick={() => setQueueMode(mode.value)}
                    className={`w-full rounded-xl border p-3.5 text-left transition ${
                      queueMode === mode.value
                        ? 'border-emerald-500/50 bg-emerald-500/10'
                        : 'border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.05]'
                    }`}
                  >
                    <div className="text-sm font-medium text-white">{mode.label}</div>
                    <div className="text-xs text-zinc-400 mt-0.5">{mode.description}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Permissions & Vote Threshold */}
            <div className="rounded-2xl border border-white/[0.07] bg-obsidian-900/60 p-4 space-y-3.5">
              {queueMode === 'HOST_ONLY' && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  Host Only mode locks playback, skipping, and queue edits exclusively to the host. Listeners can chat and suggest songs.
                </div>
              )}

              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-white">Shared playback controls</div>
                  <div className="text-xs text-zinc-400">
                    Allow participants to play, pause, and seek together.
                  </div>
                </div>
                <input
                  type="checkbox"
                  disabled={queueMode === 'HOST_ONLY'}
                  checked={queueMode === 'HOST_ONLY' ? false : allowParticipantControl}
                  onChange={(e) => setAllowParticipantControl(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500 disabled:opacity-50"
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-medium text-white">Shared queue additions</div>
                  <div className="text-xs text-zinc-400">
                    Allow participants to search and add tracks to the queue.
                  </div>
                </div>
                <input
                  type="checkbox"
                  disabled={queueMode === 'HOST_ONLY'}
                  checked={queueMode === 'HOST_ONLY' ? false : allowParticipantQueue}
                  onChange={(e) => setAllowParticipantQueue(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500 disabled:opacity-50"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="font-medium text-zinc-300">Vote-to-skip threshold</span>
                  <span className="font-mono text-emerald-400">{voteSkipThreshold}%</span>
                </div>
                <input
                  type="range"
                  min={25}
                  max={100}
                  step={5}
                  disabled={queueMode === 'HOST_ONLY'}
                  value={voteSkipThreshold}
                  onChange={(e) => setVoteSkipThreshold(Number(e.target.value))}
                  className="w-full accent-emerald-500 disabled:opacity-50"
                />
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 hover:bg-emerald-400 px-6 py-3.5 text-sm font-semibold text-zinc-950 transition disabled:opacity-50"
            >
              {submitting ? 'Creating room...' : 'Create Room & Enter'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
