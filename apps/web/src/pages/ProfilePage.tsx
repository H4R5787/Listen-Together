import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type {
  MusicSearchResult,
  PlaylistPlaybackPermission,
  SavedPlaylistDTO,
} from '@listen-together/shared';
import {
  Check,
  Edit3,
  Film,
  ListMusic,
  Loader2,
  Lock,
  LogOut,
  Music,
  Play,
  Plus,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Navbar } from '../components/layout/Navbar';
import { ProfileMusicFinder } from '../components/profile/ProfileMusicFinder';
import { api, ApiError } from '../lib/api';
import { formatMs } from '../lib/format';
import { getUploadBadge } from '../lib/musicHelpers';
import { useAuthStore } from '../stores/authStore';
import {
  ensureRegisteredBackendSession,
  useFirebaseAuthStore,
} from '../stores/firebaseAuthStore';

function upsertPlaylist(list: SavedPlaylistDTO[], nextItem: SavedPlaylistDTO): SavedPlaylistDTO[] {
  const idx = list.findIndex((p) => p.id === nextItem.id);
  if (idx === -1) {
    return [nextItem, ...list];
  }
  const copy = [...list];
  copy[idx] = nextItem;
  return copy;
}

function dedupePlaylists(list: SavedPlaylistDTO[]): SavedPlaylistDTO[] {
  const seen = new Set<string>();
  const result: SavedPlaylistDTO[] = [];
  for (const item of list) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      result.push(item);
    }
  }
  return result;
}

export function ProfilePage() {
  const navigate = useNavigate();
  const firebaseUser = useFirebaseAuthStore((s) => s.firebaseUser);
  const authInitialized = useFirebaseAuthStore((s) => s.authInitialized);
  const logoutFirebaseUser = useFirebaseAuthStore((s) => s.logoutFirebaseUser);

  const user = useAuthStore((s) => s.user);
  const setSession = useAuthStore((s) => s.setSession);

  const [playlists, setPlaylists] = useState<SavedPlaylistDTO[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Display name editor
  const [displayNameInput, setDisplayNameInput] = useState(user?.displayName ?? '');
  const [savingName, setSavingName] = useState(false);

  // New playlist form
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newPlaybackPermission, setNewPlaybackPermission] =
    useState<PlaylistPlaybackPermission>('EVERYONE');
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);

  // Rename / update selected playlist
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editPlaylistName, setEditPlaylistName] = useState('');
  const [savingPlaylistEdit, setSavingPlaylistEdit] = useState(false);
  const [updatingPermissionId, setUpdatingPermissionId] = useState<string | null>(null);

  // Launch room from playlist
  const [startingRoomId, setStartingRoomId] = useState<string | null>(null);

  useEffect(() => {
    if (user?.displayName) {
      setDisplayNameInput(user.displayName);
    }
  }, [user?.displayName]);

  const loadPlaylists = useCallback(async () => {
    if (!firebaseUser) return;
    setLoading(true);
    setError(null);
    try {
      const ready = await ensureRegisteredBackendSession();
      if (!ready && !useAuthStore.getState().token) {
        setError('Please sign in again to load your saved playlists.');
        return;
      }

      let res: { playlists: SavedPlaylistDTO[] };
      try {
        res = await api.listPlaylists();
      } catch (firstErr) {
        if (firstErr instanceof ApiError && firstErr.status === 401) {
          const refreshed = await ensureRegisteredBackendSession(true);
          if (!refreshed) {
            throw firstErr;
          }
          res = await api.listPlaylists();
        } else {
          throw firstErr;
        }
      }

      const unique = dedupePlaylists(res.playlists);
      setPlaylists(unique);
      setSelectedId((prev) => {
        if (prev && unique.some((p) => p.id === prev)) return prev;
        return unique[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load playlists.');
    } finally {
      setLoading(false);
    }
  }, [firebaseUser]);

  useEffect(() => {
    if (firebaseUser) {
      void loadPlaylists();
    }
  }, [firebaseUser, loadPlaylists]);

  const selectedPlaylist = playlists.find((p) => p.id === selectedId) ?? null;

  async function handleSaveDisplayName(e: FormEvent) {
    e.preventDefault();
    const clean = displayNameInput.trim();
    if (!clean || savingName) return;
    setSavingName(true);
    setError(null);
    try {
      await ensureRegisteredBackendSession();
      const res = await api.updateProfileDisplayName(clean);
      setSession(res.user, res.token);
      setNotice('Display name updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update display name.');
    } finally {
      setSavingName(false);
    }
  }

  async function handleCreatePlaylist(e: FormEvent) {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName || creatingPlaylist) return;
    setCreatingPlaylist(true);
    setError(null);
    try {
      await ensureRegisteredBackendSession();
      const res = await api.createPlaylist({
        name: cleanName,
        description: newDescription.trim() || null,
        ...(newPlaybackPermission === 'HOST_ONLY' ? { playbackPermission: 'HOST_ONLY' } : {}),
      });
      setPlaylists((prev) => upsertPlaylist(prev, res.playlist));
      setSelectedId(res.playlist.id);
      setNewName('');
      setNewDescription('');
      setNewPlaybackPermission('EVERYONE');
      setNotice(`Created playlist "${res.playlist.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create playlist.');
    } finally {
      setCreatingPlaylist(false);
    }
  }

  async function handleRenamePlaylist(playlistId: string) {
    const clean = editPlaylistName.trim();
    if (!clean || savingPlaylistEdit) return;
    setSavingPlaylistEdit(true);
    setError(null);
    try {
      await ensureRegisteredBackendSession();
      const res = await api.updatePlaylist(playlistId, { name: clean });
      setPlaylists((prev) => upsertPlaylist(prev, res.playlist));
      setEditingPlaylistId(null);
      setNotice(`Renamed playlist to "${res.playlist.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename playlist.');
    } finally {
      setSavingPlaylistEdit(false);
    }
  }

  async function handleUpdatePlaylistPermission(
    playlist: SavedPlaylistDTO,
    playbackPermission: PlaylistPlaybackPermission,
  ) {
    const currentPermission = playlist.playbackPermission ?? 'EVERYONE';
    if (currentPermission === playbackPermission || updatingPermissionId) return;
    setUpdatingPermissionId(playlist.id);
    setError(null);
    try {
      await ensureRegisteredBackendSession();
      const res = await api.updatePlaylist(playlist.id, { playbackPermission });
      setPlaylists((prev) => upsertPlaylist(prev, res.playlist));
      const modeLabel = playbackPermission === 'HOST_ONLY' ? 'Host Only' : 'Everyone Can Control';
      const syncedCount = res.syncedRoomCount ?? 0;
      setNotice(
        syncedCount > 0
          ? `Updated "${res.playlist.name}" to ${modeLabel} and synced ${syncedCount} active ${
              syncedCount === 1 ? 'room' : 'rooms'
            }.`
          : `Updated "${res.playlist.name}" playback setting to ${modeLabel}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update playlist permissions.');
    } finally {
      setUpdatingPermissionId(null);
    }
  }

  async function handleDeletePlaylist(playlist: SavedPlaylistDTO) {
    setError(null);
    try {
      await ensureRegisteredBackendSession();
      await api.deletePlaylist(playlist.id);
      setPlaylists((prev) => {
        const next = prev.filter((p) => p.id !== playlist.id);
        if (selectedId === playlist.id) {
          setSelectedId(next[0]?.id ?? null);
        }
        return next;
      });
      setNotice(`Deleted "${playlist.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete playlist.');
    }
  }

  async function handleAddTracksToPlaylist(
    tracks: MusicSearchResult[],
    options?: { quickPlaylistName?: string },
  ) {
    if (tracks.length === 0) return;
    setError(null);
    try {
      await ensureRegisteredBackendSession();
      if (!selectedPlaylist) {
        const targetName =
          options?.quickPlaylistName?.trim() || newName.trim() || 'My Playlist';
        const res = await api.createPlaylist({
          name: targetName,
          description: newDescription.trim() || null,
          ...(newPlaybackPermission === 'HOST_ONLY' ? { playbackPermission: 'HOST_ONLY' } : {}),
          tracks,
        });
        setPlaylists((prev) => upsertPlaylist(prev, res.playlist));
        setSelectedId(res.playlist.id);
        setNewName('');
        setNewDescription('');
        setNewPlaybackPermission('EVERYONE');
        setNotice(
          tracks.length === 1
            ? `Created "${res.playlist.name}" with "${tracks[0]!.title}".`
            : `Created "${res.playlist.name}" with ${res.playlist.trackCount} tracks.`,
        );
        return;
      }

      const res =
        tracks.length === 1
          ? await api.addTrackToPlaylist(selectedPlaylist.id, tracks[0]!)
          : await api.addTracksToPlaylist(selectedPlaylist.id, tracks);
      setPlaylists((prev) => upsertPlaylist(prev, res.playlist));
      setNotice(
        res.addedCount === 0
          ? tracks.length === 1
            ? `"${tracks[0]!.title}" is already in "${res.playlist.name}".`
            : `Those tracks are already in "${res.playlist.name}".`
          : tracks.length === 1
            ? `Added "${tracks[0]!.title}" to "${res.playlist.name}".`
            : `Added ${res.addedCount} tracks to "${res.playlist.name}".`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add song to playlist.');
    }
  }

  async function handleRemoveTrack(playlistId: string, itemId: string) {
    setError(null);
    try {
      await ensureRegisteredBackendSession();
      const res = await api.removeTrackFromPlaylist(playlistId, itemId);
      setPlaylists((prev) => upsertPlaylist(prev, res.playlist));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove track.');
    }
  }

  async function handleStartRoomWithPlaylist(playlist: SavedPlaylistDTO) {
    if (startingRoomId) return;
    setStartingRoomId(playlist.id);
    setError(null);
    try {
      await ensureRegisteredBackendSession();
      const isHostOnly = playlist.playbackPermission === 'HOST_ONLY';
      const { room } = await api.createRoom({
        name: playlist.name.slice(0, 64),
        privacy: 'PRIVATE',
        queueMode: isHostOnly ? 'HOST_ONLY' : 'FCFS',
        voteSkipThreshold: 60,
        maxParticipants: 10,
        allowParticipantControl: !isHostOnly,
        allowParticipantQueue: !isHostOnly,
        sourcePlaylistId: playlist.id,
      });

      const initialTracks = playlist.tracks.map((item) => ({
        provider: item.track.provider,
        providerTrackId: item.track.providerTrackId,
        title: item.track.title,
        artist: item.track.artist,
        artworkUrl: item.track.artworkUrl,
        durationMs: item.track.durationMs,
        isEmbeddable: item.track.isEmbeddable,
      }));

      navigate(`/room/${room.id}`, { state: { initialTracks } });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not launch room with playlist.');
    } finally {
      setStartingRoomId(null);
    }
  }

  if (!authInitialized) {
    return (
      <div className="min-h-screen bg-obsidian-950 text-zinc-100 flex flex-col">
        <Navbar />
        <div className="flex-1 flex items-center justify-center text-sm text-zinc-400">
          Loading profile...
        </div>
      </div>
    );
  }

  // Strictly block guest listeners & unauthenticated visitors from saved profile playlists
  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-obsidian-950 text-zinc-100 flex flex-col">
        <Navbar />
        <main className="flex-1 flex items-center justify-center px-4 py-12">
          <div className="w-full max-w-md rounded-3xl border border-white/[0.08] bg-obsidian-900 p-7 text-center space-y-5 shadow-xl shadow-black/30">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              <Lock className="h-6 w-6" />
            </div>
            <div className="space-y-2">
              <h1 className="text-xl font-bold text-white">Account Required for Saved Playlists</h1>
              <p className="text-sm text-zinc-400 leading-relaxed">
                Create an account or sign in to store and organize playlists in your profile. Guest
                listeners can join and listen in rooms, but playlists are not saved for guests.
              </p>
            </div>
            <div className="flex flex-col gap-2.5 pt-1">
              <Link
                to="/login"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition"
              >
                <UserPlus className="h-4 w-4" />
                Sign In or Create Account
              </Link>
              <Link
                to="/join"
                className="inline-flex w-full items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2.5 text-sm font-medium text-zinc-200 transition"
              >
                Join Room as Guest
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100 flex flex-col">
      <Navbar />

      <main className="flex-1 mx-auto w-full max-w-6xl px-3 sm:px-6 py-4 sm:py-8 space-y-4 sm:space-y-6 min-w-0">
        {/* Profile Header Card */}
        <section className="glass-surface rounded-2xl sm:rounded-3xl p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 lg:flex-row lg:items-center lg:justify-between min-w-0">
          <div className="flex items-start gap-3.5 sm:gap-4 min-w-0">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-300 font-bold text-lg shrink-0">
              {(user?.displayName || firebaseUser.email || 'U').slice(0, 2).toUpperCase()}
            </div>
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h1 className="text-lg sm:text-xl font-bold text-white truncate max-w-full">
                  {user?.displayName || firebaseUser.email?.split('@')[0] || 'My Profile'}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 shrink-0">
                  <ShieldCheck className="h-3 w-3" />
                  Registered Account
                </span>
              </div>
              {firebaseUser.email && (
                <p className="text-sm text-zinc-400 truncate">{firebaseUser.email}</p>
              )}
              <p className="text-xs text-zinc-500">
                {playlists.length} saved {playlists.length === 1 ? 'playlist' : 'playlists'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5 sm:gap-3 w-full lg:w-auto min-w-0">
            <form onSubmit={handleSaveDisplayName} className="flex items-center gap-2 w-full sm:w-auto min-w-0">
              <label htmlFor="profile-display-name" className="sr-only">
                Display Name
              </label>
              <input
                id="profile-display-name"
                type="text"
                maxLength={32}
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                placeholder="Display name"
                className="flex-1 sm:flex-initial min-w-0 sm:w-48 rounded-xl border border-white/[0.1] bg-obsidian-950 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!displayNameInput.trim() || savingName}
                className="rounded-xl border border-white/[0.1] bg-white/[0.05] hover:bg-white/[0.1] px-3 py-2 text-xs font-medium text-white transition disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {savingName ? 'Saving...' : 'Update Name'}
              </button>
            </form>

            <button
              type="button"
              onClick={() => void logoutFirebaseUser().then(() => navigate('/login'))}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-3.5 py-2 text-xs font-medium text-zinc-200 transition whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              Log Out
            </button>
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="flex items-start sm:items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 min-w-0"
          >
            <span className="min-w-0 flex-1 break-words leading-snug">{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="text-rose-300 hover:text-white shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {notice && (
          <div className="flex items-start sm:items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200 min-w-0">
            <span className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
              <Check className="h-4 w-4 shrink-0 mt-0.5 sm:mt-0" />
              <span className="min-w-0 break-words leading-snug">{notice}</span>
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="text-emerald-300 hover:text-white shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Playlists Workspace */}
        <div className="grid gap-4 sm:gap-6 lg:grid-cols-12 min-w-0">
          {/* Left: Create + Playlist List */}
          <section className="lg:col-span-5 space-y-4 min-w-0">
            <form onSubmit={handleCreatePlaylist} className="glass-surface rounded-2xl p-4 sm:p-5 space-y-3 min-w-0">
              <div className="flex items-center gap-2">
                <ListMusic className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-white">Create New Playlist</h2>
              </div>
              <div className="min-w-0">
                <label htmlFor="new-playlist-name" className="block text-xs text-zinc-400 mb-1">
                  Playlist Name
                </label>
                <input
                  id="new-playlist-name"
                  type="text"
                  required
                  maxLength={64}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Night Drive Mix"
                  className="w-full min-w-0 rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2 text-sm text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="new-playlist-desc" className="block text-xs text-zinc-400 mb-1">
                  Description (optional)
                </label>
                <input
                  id="new-playlist-desc"
                  type="text"
                  maxLength={200}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Chill lo-fi & late night tracks"
                  className="w-full min-w-0 rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                />
              </div>
              <div className="min-w-0">
                <span className="block text-xs text-zinc-400 mb-1.5">Playback Permissions</span>
                <div className="grid grid-cols-2 gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setNewPlaybackPermission('EVERYONE')}
                    className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                      newPlaybackPermission === 'EVERYONE'
                        ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                        : 'border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Everyone</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setNewPlaybackPermission('HOST_ONLY')}
                    className={`flex min-w-0 items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                      newPlaybackPermission === 'HOST_ONLY'
                        ? 'border-amber-500/50 bg-amber-500/15 text-amber-200'
                        : 'border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Host Only</span>
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={!newName.trim() || creatingPlaylist}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition disabled:opacity-50"
              >
                <Plus className="h-4 w-4" />
                <span>{creatingPlaylist ? 'Creating...' : 'Create Playlist'}</span>
              </button>
            </form>

            <div className="glass-surface rounded-2xl p-4 space-y-2.5">
              <h2 className="text-sm font-semibold text-white px-1">Your Saved Playlists</h2>

              {loading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                  <span>Loading playlists...</span>
                </div>
              ) : playlists.length === 0 ? (
                <div className="py-8 text-center text-xs text-zinc-500">
                  You don&apos;t have any saved playlists yet. Create one above or save songs while
                  listening in a room!
                </div>
              ) : (
                <div className="space-y-2">
                  {playlists.map((pl) => {
                    const isSelected = pl.id === selectedId;
                    const isEditing = editingPlaylistId === pl.id;
                    return (
                      <div
                        key={pl.id}
                        className={`rounded-xl border p-3 transition min-w-0 overflow-hidden ${
                          isSelected
                            ? 'border-emerald-500/45 bg-emerald-500/10'
                            : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05]'
                        }`}
                      >
                        {isEditing ? (
                          <div className="flex flex-wrap items-center gap-2 min-w-0">
                            <input
                              type="text"
                              maxLength={64}
                              aria-label="Edit playlist name"
                              value={editPlaylistName}
                              onChange={(e) => setEditPlaylistName(e.target.value)}
                              className="flex-1 min-w-0 rounded-lg border border-white/[0.15] bg-obsidian-950 px-2.5 py-1.5 text-xs text-white focus:border-emerald-400/60 focus:outline-none"
                            />
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                disabled={savingPlaylistEdit || !editPlaylistName.trim()}
                                onClick={() => void handleRenamePlaylist(pl.id)}
                                className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-zinc-950 disabled:opacity-50"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingPlaylistId(null)}
                                className="rounded-lg bg-white/[0.06] px-2 py-1.5 text-[11px] text-zinc-300"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-2 min-w-0">
                            <button
                              type="button"
                              onClick={() => setSelectedId(pl.id)}
                              className="flex-1 text-left min-w-0 overflow-hidden"
                            >
                              <div className="truncate text-sm font-semibold text-white">
                                {pl.name}
                              </div>
                              {pl.description && (
                                <div className="truncate text-xs text-zinc-400 mt-0.5">
                                  {pl.description}
                                </div>
                              )}
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 mt-1">
                                <span>
                                  {pl.trackCount} {pl.trackCount === 1 ? 'track' : 'tracks'}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                    pl.playbackPermission === 'HOST_ONLY'
                                      ? 'border border-amber-500/30 bg-amber-500/10 text-amber-300'
                                      : 'border border-white/[0.08] bg-white/[0.04] text-zinc-400'
                                  }`}
                                >
                                  {pl.playbackPermission === 'HOST_ONLY' ? 'Host Only' : 'Everyone'}
                                </span>
                              </div>
                            </button>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPlaylistId(pl.id);
                                  setEditPlaylistName(pl.name);
                                }}
                                aria-label={`Rename ${pl.name}`}
                                className="rounded-lg p-1.5 text-zinc-400 hover:text-white hover:bg-white/[0.08] transition"
                              >
                                <Edit3 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeletePlaylist(pl)}
                                aria-label={`Delete ${pl.name}`}
                                className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Right: Always-available Search & MP3/MP4 Upload + Selected Playlist Detail */}
          <section className="lg:col-span-7 glass-surface rounded-2xl p-3.5 sm:p-5 flex flex-col gap-5 min-w-0 overflow-hidden">
            <ProfileMusicFinder
              playlists={playlists}
              selectedPlaylist={selectedPlaylist}
              onSelectPlaylist={setSelectedId}
              onAddTracks={handleAddTracksToPlaylist}
            />

            {!selectedPlaylist ? (
              <div className="flex-1 flex flex-col items-center justify-center py-8 sm:py-10 text-center space-y-2 px-2">
                <Music className="h-9 w-9 text-zinc-600" />
                <p className="text-sm font-medium text-zinc-300">No playlist selected yet</p>
                <p className="text-xs text-zinc-500 max-w-sm">
                  Search outside music or upload an MP3/MP4 file above to create a playlist
                  automatically, or name a new playlist on the left.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-col gap-3 border-b border-white/[0.06] pb-4 min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 min-w-0">
                    <div className="min-w-0 flex-1">
                      <h2 className="text-lg font-bold text-white truncate">
                        {selectedPlaylist.name}
                      </h2>
                      {selectedPlaylist.description && (
                        <p className="text-xs text-zinc-400 mt-0.5 break-words">
                          {selectedPlaylist.description}
                        </p>
                      )}
                      <p className="text-xs text-zinc-500 mt-1">
                        {selectedPlaylist.trackCount}{' '}
                        {selectedPlaylist.trackCount === 1 ? 'track' : 'tracks'}
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={selectedPlaylist.tracks.length === 0 || startingRoomId === selectedPlaylist.id}
                      onClick={() => void handleStartRoomWithPlaylist(selectedPlaylist)}
                      className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 sm:py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-40 shrink-0 whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        {startingRoomId === selectedPlaylist.id
                          ? 'Starting Room...'
                          : 'Play in New Room'}
                      </span>
                    </button>
                  </div>

                  {/* Playback Permissions Control (syncs immediately with active rooms) */}
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 rounded-xl border border-white/[0.07] bg-obsidian-950/60 p-3 sm:px-3.5 sm:py-2.5 min-w-0">
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-white">Room Playback Permissions</div>
                      <div className="text-[11px] text-zinc-400 leading-snug">
                        Changes sync immediately to any active room started from this playlist.
                      </div>
                    </div>
                    <div
                      role="group"
                      aria-label="Playlist playback permissions"
                      className="grid grid-cols-2 sm:inline-flex w-full sm:w-auto rounded-xl border border-white/[0.08] bg-obsidian-900 p-0.5 shrink-0 min-w-0"
                    >
                      <button
                        type="button"
                        disabled={updatingPermissionId === selectedPlaylist.id}
                        aria-pressed={selectedPlaylist.playbackPermission !== 'HOST_ONLY'}
                        onClick={() =>
                          void handleUpdatePlaylistPermission(selectedPlaylist, 'EVERYONE')
                        }
                        className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 sm:px-2.5 py-1.5 text-[11px] font-medium transition disabled:opacity-50 min-w-0 whitespace-nowrap ${
                          selectedPlaylist.playbackPermission !== 'HOST_ONLY'
                            ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-500/35'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        <Users className="h-3 w-3 shrink-0" />
                        <span className="truncate">Everyone Can Control</span>
                      </button>
                      <button
                        type="button"
                        disabled={updatingPermissionId === selectedPlaylist.id}
                        aria-pressed={selectedPlaylist.playbackPermission === 'HOST_ONLY'}
                        onClick={() =>
                          void handleUpdatePlaylistPermission(selectedPlaylist, 'HOST_ONLY')
                        }
                        className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 sm:px-2.5 py-1.5 text-[11px] font-medium transition disabled:opacity-50 min-w-0 whitespace-nowrap ${
                          selectedPlaylist.playbackPermission === 'HOST_ONLY'
                            ? 'bg-amber-500/20 text-amber-200 border border-amber-500/35'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        <Lock className="h-3 w-3 shrink-0" />
                        <span className="truncate">Host Only</span>
                      </button>
                    </div>
                  </div>
                </div>

                {/* Playlist Track List */}
                <div className="space-y-2 min-w-0">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Tracks in Playlist
                  </h3>
                  {selectedPlaylist.tracks.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-white/[0.08] py-10 px-4 text-center text-xs text-zinc-500">
                      This playlist is empty. Search music or upload MP3/MP4 files above, or save
                      tracks from any listening room.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[380px] overflow-y-auto overflow-x-hidden pr-0.5 sm:pr-1">
                      {selectedPlaylist.tracks.map((item, idx) => {
                        const badge = getUploadBadge(item.track);
                        return (
                          <div
                            key={item.id}
                            className="flex items-center gap-2 sm:gap-3 rounded-xl border border-white/[0.06] bg-white/[0.025] p-2 sm:p-2.5 min-w-0"
                          >
                            <span className="w-5 text-center font-mono text-[11px] text-zinc-500 shrink-0">
                              {idx + 1}
                            </span>
                            {item.track.artworkUrl ? (
                              <img
                                src={item.track.artworkUrl}
                                alt={item.track.title}
                                className="h-10 w-10 rounded-lg object-cover shrink-0"
                              />
                            ) : badge ? (
                              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-300 shrink-0">
                                {badge.isVideo ? (
                                  <Film className="h-4 w-4" />
                                ) : (
                                  <Music className="h-4 w-4" />
                                )}
                              </div>
                            ) : (
                              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-500 shrink-0">
                                <Music className="h-4 w-4" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1 overflow-hidden">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="truncate min-w-0 text-xs font-medium text-white">
                                  {item.track.title}
                                </span>
                                {badge && (
                                  <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
                                    {badge.label}
                                  </span>
                                )}
                              </div>
                              <div className="truncate text-[11px] text-zinc-400">
                                {item.track.artist}
                                {item.track.durationMs ? ` · ${formatMs(item.track.durationMs)}` : ''}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleRemoveTrack(selectedPlaylist.id, item.id)}
                              aria-label={`Remove ${item.track.title} from playlist`}
                              className="rounded-lg p-1.5 text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition shrink-0"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
