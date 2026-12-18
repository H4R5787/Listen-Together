import { useEffect, useState, type FormEvent } from 'react';
import type { MusicSearchResult, SavedPlaylistDTO } from '@listen-together/shared';
import { BookmarkPlus, Check, Loader2, Plus, X } from 'lucide-react';
import { api } from '../../lib/api';
import { ensureRegisteredBackendSession } from '../../stores/firebaseAuthStore';

interface SaveToPlaylistModalProps {
  open: boolean;
  tracks: MusicSearchResult[];
  contextLabel?: string;
  onClose: () => void;
  onSaved?: (playlist: SavedPlaylistDTO, addedCount: number) => void;
}

export function SaveToPlaylistModal({
  open,
  tracks,
  contextLabel,
  onClose,
  onSaved,
}: SaveToPlaylistModalProps) {
  const [playlists, setPlaylists] = useState<SavedPlaylistDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setNotice(null);
    setNewName('');

    void (async () => {
      try {
        await ensureRegisteredBackendSession();
        const res = await api.listPlaylists();
        if (!cancelled) {
          setPlaylists(res.playlists);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to load your saved playlists.');
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open]);

  if (!open) return null;

  async function handleSaveToExisting(playlistId: string) {
    if (tracks.length === 0 || savingId || creating) return;
    setSavingId(playlistId);
    setError(null);
    try {
      await ensureRegisteredBackendSession();
      const res =
        tracks.length === 1
          ? await api.addTrackToPlaylist(playlistId, tracks[0]!)
          : await api.addTracksToPlaylist(playlistId, tracks);

      setPlaylists((prev) => prev.map((p) => (p.id === res.playlist.id ? res.playlist : p)));
      setNotice(
        res.addedCount === 0
          ? `Already in "${res.playlist.name}".`
          : `Saved ${res.addedCount} ${res.addedCount === 1 ? 'track' : 'tracks'} to "${res.playlist.name}".`,
      );
      onSaved?.(res.playlist, res.addedCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save to playlist.');
    } finally {
      setSavingId(null);
    }
  }

  async function handleCreateAndSave(e: FormEvent) {
    e.preventDefault();
    const cleanName = newName.trim();
    if (!cleanName || creating || savingId) return;
    setCreating(true);
    setError(null);
    try {
      await ensureRegisteredBackendSession();
      const res = await api.createPlaylist({
        name: cleanName,
        tracks,
      });
      setPlaylists((prev) => [res.playlist, ...prev]);
      setNewName('');
      setNotice(`Created "${res.playlist.name}" with ${res.playlist.trackCount} ${res.playlist.trackCount === 1 ? 'track' : 'tracks'}.`);
      onSaved?.(res.playlist, res.playlist.trackCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create playlist.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Save to Profile Playlist"
    >
      <div className="glass-elevated w-full max-w-md rounded-2xl p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto overflow-x-hidden min-w-0">
        <div className="flex items-start justify-between gap-3 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <BookmarkPlus className="h-5 w-5 text-emerald-400 shrink-0" />
            <div className="min-w-0 flex-1">
              <h2 className="text-base font-semibold text-white">Save to Profile Playlist</h2>
              <p className="text-xs text-zinc-400 truncate">
                {contextLabel ||
                  (tracks.length === 1
                    ? tracks[0]!.title
                    : `${tracks.length} tracks from room`)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close save playlist dialog"
            className="rounded-lg p-1 text-zinc-400 hover:text-white hover:bg-white/[0.08] transition"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200 break-words min-w-0">
            {error}
          </div>
        )}

        {notice && (
          <div className="flex items-start sm:items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200 min-w-0">
            <Check className="h-3.5 w-3.5 shrink-0 mt-0.5 sm:mt-0" />
            <span className="min-w-0 break-words">{notice}</span>
          </div>
        )}

        <div className="space-y-2 max-h-52 overflow-y-auto overflow-x-hidden pr-0.5 sm:pr-1">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              <span>Loading your playlists...</span>
            </div>
          ) : playlists.length === 0 ? (
            <p className="py-4 text-center text-xs text-zinc-500">
              No saved playlists yet. Create your first one below.
            </p>
          ) : (
            playlists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                disabled={Boolean(savingId) || creating}
                onClick={() => void handleSaveToExisting(pl.id)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.07] hover:border-emerald-500/40 px-3.5 py-2.5 text-left transition disabled:opacity-50 min-w-0"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium text-white">{pl.name}</div>
                  <div className="text-[11px] text-zinc-400">
                    {pl.trackCount} {pl.trackCount === 1 ? 'track' : 'tracks'}
                  </div>
                </div>
                <span className="shrink-0 rounded-lg bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
                  {savingId === pl.id ? 'Saving...' : 'Add'}
                </span>
              </button>
            ))
          )}
        </div>

        <form onSubmit={handleCreateAndSave} className="border-t border-white/[0.08] pt-4 space-y-2.5 min-w-0">
          <label htmlFor="modal-new-playlist-name" className="block text-xs font-medium text-zinc-300">
            Or create a new playlist
          </label>
          <div className="flex flex-col sm:flex-row gap-2 min-w-0">
            <input
              id="modal-new-playlist-name"
              type="text"
              maxLength={64}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g., Late Night Favorites"
              className="flex-1 min-w-0 rounded-xl border border-white/[0.1] bg-obsidian-950 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newName.trim() || creating || Boolean(savingId)}
              className="inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-50 shrink-0 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>{creating ? 'Creating...' : 'Create & Save'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
