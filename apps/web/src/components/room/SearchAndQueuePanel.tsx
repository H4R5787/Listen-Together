import { useState, type FormEvent } from 'react';
import {
  canAddToQueue,
  canRemoveQueueItem,
  canReorderQueue,
  type MusicSearchResult,
  type ParticipantRole,
  type QueueItemDTO,
  type RoomDTO,
} from '@listen-together/shared';
import {
  ArrowDown,
  ArrowUp,
  ListMusic,
  Loader2,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatMs } from '../../lib/format';

interface SearchAndQueuePanelProps {
  room: RoomDTO;
  role: ParticipantRole;
  currentUserId: string;
  queue: QueueItemDTO[];
  onAddTrack: (track: MusicSearchResult) => Promise<boolean>;
  onRemoveItem: (queueItemId: string) => void;
  onReorderItem: (queueItemId: string, targetIndex: number) => void;
}

const QUEUE_MODE_LABELS: Record<RoomDTO['queueMode'], string> = {
  FCFS: 'First Come, First Served',
  TAKE_TURNS: 'Take Turns',
  VOTE_SKIP: 'Vote to Skip',
};

export function SearchAndQueuePanel({
  room,
  role,
  currentUserId,
  queue,
  onAddTrack,
  onRemoveItem,
  onReorderItem,
}: SearchAndQueuePanelProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MusicSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);

  const canAdd = canAddToQueue(role, room);
  const canReorder = canReorderQueue(role, room);

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    setSearching(true);
    setSearchError(null);
    try {
      const res = await api.searchMusic(trimmed, 10);
      setResults(res.results);
      if (res.results.length === 0) {
        setSearchError('No embeddable YouTube tracks found for that query.');
      }
    } catch (err) {
      setResults([]);
      setSearchError(err instanceof Error ? err.message : 'Music search failed');
    } finally {
      setSearching(false);
    }
  }

  async function handleAdd(track: MusicSearchResult) {
    setAddingId(track.providerTrackId);
    const ok = await onAddTrack(track);
    setAddingId(null);
    if (ok) {
      setResults([]);
      setQuery('');
      setSearchError(null);
    }
  }

  return (
    <div className="glass-surface rounded-2xl flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3.5">
        <div className="flex items-center gap-2">
          <ListMusic className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Shared Queue</h2>
          <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-mono text-zinc-300">
            {queue.length}
          </span>
        </div>
        <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
          {QUEUE_MODE_LABELS[room.queueMode]}
        </span>
      </div>

      {/* Search Form */}
      <div className="border-b border-white/[0.06] p-3.5 space-y-2.5">
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              value={query}
              disabled={!canAdd}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                canAdd
                  ? 'Search song or paste YouTube URL...'
                  : 'Host restricted queue additions'
              }
              aria-label="Search music or paste YouTube URL"
              className="w-full rounded-xl bg-obsidian-950/90 border border-white/[0.1] pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/60 disabled:opacity-50"
            />
          </div>
          <button
            type="submit"
            disabled={!canAdd || searching || !query.trim()}
            className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-40"
          >
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}
          </button>
        </form>

        {searchError && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {searchError}
          </div>
        )}

        {/* Search Results */}
        {results.length > 0 && (
          <div className="max-h-60 overflow-y-auto space-y-1.5 rounded-xl bg-obsidian-950/70 border border-white/[0.06] p-2">
            <div className="flex items-center justify-between px-1.5 py-1">
              <span className="text-[11px] font-medium text-zinc-400">Search Results</span>
              <button
                type="button"
                onClick={() => setResults([])}
                className="text-[11px] text-zinc-400 hover:text-white"
              >
                Clear
              </button>
            </div>
            {results.map((track) => (
              <div
                key={track.providerTrackId}
                className="flex items-center gap-2.5 rounded-lg p-1.5 hover:bg-white/[0.05] transition"
              >
                {track.artworkUrl ? (
                  <img
                    src={track.artworkUrl}
                    alt={track.title}
                    className="h-10 w-14 rounded-md object-cover shrink-0"
                  />
                ) : (
                  <div className="h-10 w-14 rounded-md bg-white/[0.06] shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-white">{track.title}</div>
                  <div className="truncate text-[11px] text-zinc-400">
                    {track.artist}
                    {track.durationMs ? ` · ${formatMs(track.durationMs)}` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={addingId === track.providerTrackId}
                  onClick={() => void handleAdd(track)}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 transition shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Upcoming Queue List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {queue.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <ListMusic className="h-8 w-8 text-zinc-600" />
            <p className="mt-2.5 text-sm font-medium text-zinc-300">Queue is empty</p>
            <p className="mt-1 text-xs text-zinc-500 max-w-[220px]">
              Search for tracks above or paste any YouTube link to line up music.
            </p>
          </div>
        ) : (
          queue.map((item, idx) => {
            const canRemove = canRemoveQueueItem(role, currentUserId, item.addedById, room);
            return (
              <div
                key={item.id}
                className="group flex items-center gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.025] p-2.5 hover:bg-white/[0.05] transition"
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
                  <div className="h-10 w-10 rounded-lg bg-white/[0.06] shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium text-white">
                    {item.track.title}
                  </div>
                  <div className="truncate text-[11px] text-zinc-400">
                    {item.track.artist} · Added by {item.addedByName}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {canReorder && (
                    <>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onReorderItem(item.id, idx - 1)}
                        aria-label={`Move ${item.track.title} up`}
                        className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] disabled:opacity-25"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === queue.length - 1}
                        onClick={() => onReorderItem(item.id, idx + 1)}
                        aria-label={`Move ${item.track.title} down`}
                        className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.08] disabled:opacity-25"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  {canRemove && (
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      aria-label={`Remove ${item.track.title}`}
                      className="p-1 rounded-md text-zinc-400 hover:text-rose-400 hover:bg-rose-500/10 transition"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
