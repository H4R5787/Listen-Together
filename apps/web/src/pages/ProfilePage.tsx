import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { MusicSearchResult, SavedPlaylistDTO } from '@listen-together/shared';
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
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { Navbar } from '../components/layout/Navbar';
import { api } from '../lib/api';
import { formatMs } from '../lib/format';
import { useAuthStore } from '../stores/authStore';
import {
  ensureRegisteredBackendSession,
  useFirebaseAuthStore,
} from '../stores/firebaseAuthStore';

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
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);

  // Rename selected playlist
  const [editingPlaylistId, setEditingPlaylistId] = useState<string | null>(null);
  const [editPlaylistName, setEditPlaylistName] = useState('');
  const [savingPlaylistEdit, setSavingPlaylistEdit] = useState(false);

  // Add songs to selected playlist
  const [songQuery, setSongQuery] = useState('');
  const [searchingSongs, setSearchingSongs] = useState(false);
  const [songResults, setSongResults] = useState<MusicSearchResult[]>([]);
  const [songSearchError, setSongSearchError] = useState<string | null>(null);
  const [addingTrackKey, setAddingTrackKey] = useState<string | null>(null);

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
      const res = await api.listPlaylists();
      setPlaylists(res.playlists);
      setSelectedId((prev) => {
        if (prev && res.playlists.some((p) => p.id === prev)) return prev;
        return res.playlists[0]?.id ?? null;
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
      });
      setPlaylists((prev) => [res.playlist, ...prev]);
      setSelectedId(res.playlist.id);
      setNewName('');
      setNewDescription('');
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
      const res = await api.updatePlaylist(playlistId, { name: clean });
      setPlaylists((prev) => prev.map((p) => (p.id === res.playlist.id ? res.playlist : p)));
      setEditingPlaylistId(null);
      setNotice(`Renamed playlist to "${res.playlist.name}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not rename playlist.');
    } finally {
      setSavingPlaylistEdit(false);
    }
  }

  async function handleDeletePlaylist(playlist: SavedPlaylistDTO) {
    setError(null);
    try {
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

  async function handleSearchSongs(e: FormEvent) {
    e.preventDefault();
    const q = songQuery.trim();
    if (!q || searchingSongs) return;
    setSearchingSongs(true);
    setSongSearchError(null);
    try {
      await ensureRegisteredBackendSession();
      const lower = q.toLowerCase();
      if (
        lower.startsWith('http://') ||
        lower.startsWith('https://') ||
        lower.includes('youtu.be/') ||
        lower.includes('youtube.com/')
      ) {
        const resolved = await api.resolveMusicUrl(q);
        setSongResults([resolved.track]);
      } else {
        const res = await api.searchMusic(q, 8);
        setSongResults(res.results);
      }
    } catch (err) {
      setSongSearchError(err instanceof Error ? err.message : 'Unable to search songs.');
    } finally {
      setSearchingSongs(false);
    }
  }

  async function handleAddSongToSelected(track: MusicSearchResult) {
    if (!selectedPlaylist || addingTrackKey) return;
    const key = `${track.provider}:${track.providerTrackId}`;
    setAddingTrackKey(key);
    setError(null);
    try {
      const res = await api.addTrackToPlaylist(selectedPlaylist.id, track);
      setPlaylists((prev) => prev.map((p) => (p.id === res.playlist.id ? res.playlist : p)));
      setNotice(
        res.addedCount === 0
          ? `"${track.title}" is already in "${res.playlist.name}".`
          : `Added "${track.title}" to "${res.playlist.name}".`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add song to playlist.');
    } finally {
      setAddingTrackKey(null);
    }
  }

  async function handleRemoveTrack(playlistId: string, itemId: string) {
    setError(null);
    try {
      const res = await api.removeTrackFromPlaylist(playlistId, itemId);
      setPlaylists((prev) => prev.map((p) => (p.id === res.playlist.id ? res.playlist : p)));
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
      const { room } = await api.createRoom({
        name: playlist.name.slice(0, 64),
        privacy: 'PRIVATE',
        queueMode: 'FCFS',
        voteSkipThreshold: 60,
        maxParticipants: 10,
        allowParticipantControl: true,
        allowParticipantQueue: true,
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

      <main className="flex-1 mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 space-y-6">
        {/* Profile Header Card */}
        <section className="glass-surface rounded-3xl p-6 flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-300 font-bold text-lg shrink-0">
              {(user?.displayName || firebaseUser.email || 'U').slice(0, 2).toUpperCase()}
            </div>
            <div className="space-y-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold text-white truncate">
                  {user?.displayName || firebaseUser.email?.split('@')[0] || 'My Profile'}
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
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

          <div className="flex flex-wrap items-center gap-3">
            <form onSubmit={handleSaveDisplayName} className="flex items-center gap-2">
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
                className="w-40 sm:w-48 rounded-xl border border-white/[0.1] bg-obsidian-950 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!displayNameInput.trim() || savingName}
                className="rounded-xl border border-white/[0.1] bg-white/[0.05] hover:bg-white/[0.1] px-3 py-2 text-xs font-medium text-white transition disabled:opacity-50"
              >
                {savingName ? 'Saving...' : 'Update Name'}
              </button>
            </form>

            <button
              type="button"
              onClick={() => void logoutFirebaseUser().then(() => navigate('/login'))}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-3.5 py-2 text-xs font-medium text-zinc-200 transition"
            >
              <LogOut className="h-3.5 w-3.5" />
              Log Out
            </button>
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="text-rose-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {notice && (
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
            <span className="inline-flex items-center gap-2">
              <Check className="h-4 w-4 shrink-0" />
              {notice}
            </span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss notice"
              className="text-emerald-300 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Playlists Workspace */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left: Create + Playlist List */}
          <section className="lg:col-span-5 space-y-4">
            <form onSubmit={handleCreatePlaylist} className="glass-surface rounded-2xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ListMusic className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-semibold text-white">Create New Playlist</h2>
              </div>
              <div>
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
                  className="w-full rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2 text-sm text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                />
              </div>
              <div>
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
                  className="w-full rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                />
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
                        className={`rounded-xl border p-3 transition ${
                          isSelected
                            ? 'border-emerald-500/45 bg-emerald-500/10'
                            : 'border-white/[0.06] bg-white/[0.02] hover:bg-white/[0.05]'
                        }`}
                      >
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              maxLength={64}
                              aria-label="Edit playlist name"
                              value={editPlaylistName}
                              onChange={(e) => setEditPlaylistName(e.target.value)}
                              className="flex-1 rounded-lg border border-white/[0.15] bg-obsidian-950 px-2.5 py-1.5 text-xs text-white focus:border-emerald-400/60 focus:outline-none"
                            />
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
                        ) : (
                          <div className="flex items-start justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedId(pl.id)}
                              className="flex-1 text-left min-w-0"
                            >
                              <div className="truncate text-sm font-semibold text-white">
                                {pl.name}
                              </div>
                              {pl.description && (
                                <div className="truncate text-xs text-zinc-400 mt-0.5">
                                  {pl.description}
                                </div>
                              )}
                              <div className="text-[11px] text-zinc-500 mt-1">
                                {pl.trackCount} {pl.trackCount === 1 ? 'track' : 'tracks'}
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

          {/* Right: Selected Playlist Detail + Add Songs */}
          <section className="lg:col-span-7 glass-surface rounded-2xl p-5 flex flex-col gap-5">
            {!selectedPlaylist ? (
              <div className="flex-1 flex flex-col items-center justify-center py-16 text-center space-y-2">
                <Music className="h-10 w-10 text-zinc-600" />
                <p className="text-sm font-medium text-zinc-300">Select or create a playlist</p>
                <p className="text-xs text-zinc-500 max-w-sm">
                  Organize your favorite YouTube tracks into saved playlists and launch a listening
                  room anytime with one click.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.06] pb-4">
                  <div className="min-w-0">
                    <h2 className="text-lg font-bold text-white truncate">
                      {selectedPlaylist.name}
                    </h2>
                    {selectedPlaylist.description && (
                      <p className="text-xs text-zinc-400 mt-0.5">{selectedPlaylist.description}</p>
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
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-40"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>
                      {startingRoomId === selectedPlaylist.id
                        ? 'Starting Room...'
                        : 'Play in New Room'}
                    </span>
                  </button>
                </div>

                {/* Add Songs Search */}
                <form onSubmit={handleSearchSongs} className="space-y-2">
                  <label htmlFor="profile-song-search" className="block text-xs font-medium text-zinc-300">
                    Add Songs to &ldquo;{selectedPlaylist.name}&rdquo;
                  </label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
                      <input
                        id="profile-song-search"
                        type="text"
                        value={songQuery}
                        onChange={(e) => setSongQuery(e.target.value)}
                        placeholder="Search music or paste a YouTube URL..."
                        className="w-full rounded-xl border border-white/[0.1] bg-obsidian-950 pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={!songQuery.trim() || searchingSongs}
                      className="rounded-xl bg-white/[0.08] hover:bg-white/[0.14] px-4 py-2 text-xs font-semibold text-white transition disabled:opacity-40"
                    >
                      {searchingSongs ? 'Searching...' : 'Search'}
                    </button>
                  </div>

                  {songSearchError && (
                    <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                      {songSearchError}
                    </div>
                  )}

                  {songResults.length > 0 && (
                    <div className="rounded-xl border border-emerald-500/25 bg-obsidian-950/90 p-2.5 space-y-2">
                      <div className="flex items-center justify-between px-1">
                        <span className="text-[11px] font-semibold text-emerald-300">
                          Search Results ({songResults.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => setSongResults([])}
                          className="text-[11px] text-zinc-400 hover:text-white"
                        >
                          Clear
                        </button>
                      </div>
                      <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                        {songResults.map((track) => {
                          const key = `${track.provider}:${track.providerTrackId}`;
                          return (
                            <div
                              key={key}
                              className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2"
                            >
                              {track.artworkUrl ? (
                                <img
                                  src={track.artworkUrl}
                                  alt={track.title}
                                  className="h-10 w-14 rounded-lg object-cover shrink-0"
                                />
                              ) : (
                                <div className="flex h-10 w-14 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-500 shrink-0">
                                  <Film className="h-4 w-4" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-medium text-white">
                                  {track.title}
                                </div>
                                <div className="truncate text-[11px] text-zinc-400">
                                  {track.artist}
                                  {track.durationMs ? ` · ${formatMs(track.durationMs)}` : ''}
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={addingTrackKey === key}
                                onClick={() => void handleAddSongToSelected(track)}
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 transition shrink-0 disabled:opacity-50"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>{addingTrackKey === key ? 'Adding...' : 'Add'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </form>

                {/* Playlist Track List */}
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                    Tracks in Playlist
                  </h3>
                  {selectedPlaylist.tracks.length === 0 ? (
                    <div className="rounded-2xl border border-dashed border-white/[0.08] py-10 text-center text-xs text-zinc-500">
                      This playlist is empty. Search above to add tracks, or save tracks directly
                      from any listening room.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                      {selectedPlaylist.tracks.map((item, idx) => (
                        <div
                          key={item.id}
                          className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.025] p-2.5"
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
                          ) : (
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/[0.06] text-zinc-500 shrink-0">
                              <Music className="h-4 w-4" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-xs font-medium text-white">
                              {item.track.title}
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
                      ))}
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
