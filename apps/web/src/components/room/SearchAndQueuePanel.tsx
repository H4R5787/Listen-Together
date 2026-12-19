import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  canAddToQueue,
  canRemoveQueueItem,
  canReorderQueue,
  type MusicSearchResult,
  type ParticipantRole,
  type QueueItemDTO,
  type RoomDTO,
  type SavedPlaylistDTO,
  type TrackDTO,
} from '@listen-together/shared';
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  BookmarkPlus,
  Film,
  ListMusic,
  Loader2,
  Music,
  Plus,
  RotateCcw,
  Search,
  Send,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatMs } from '../../lib/format';
import { ensureRegisteredBackendSession } from '../../stores/firebaseAuthStore';
import { SaveToPlaylistModal } from './SaveToPlaylistModal';

interface SearchAndQueuePanelProps {
  room: RoomDTO;
  role: ParticipantRole;
  currentUserId: string;
  currentTrack?: TrackDTO | null;
  isPlaying?: boolean;
  playedTracks?: QueueItemDTO[];
  queue: QueueItemDTO[];
  canUseAccountPlaylists?: boolean;
  onAddTrack: (track: MusicSearchResult) => Promise<boolean>;
  onSuggestTrack?: (track: MusicSearchResult) => Promise<boolean>;
  onRemoveItem: (queueItemId: string) => void;
  onReorderItem: (queueItemId: string, targetIndex: number) => void;
}

const QUEUE_MODE_LABELS: Record<RoomDTO['queueMode'], string> = {
  FCFS: 'First Come, First Served',
  TAKE_TURNS: 'Take Turns',
  VOTE_SKIP: 'Vote to Skip',
  HOST_ONLY: 'Host Only',
};

const ACCEPTED_MEDIA_TYPES = '.mp3,.mp4,.m4a,.wav,.ogg,.webm,audio/*,video/mp4,video/webm';

function getUploadBadge(track: Pick<TrackDTO, 'provider' | 'providerTrackId'>): {
  label: string;
  isVideo: boolean;
} | null {
  if (track.provider !== 'UPLOAD') return null;
  const dot = track.providerTrackId.lastIndexOf('.');
  const ext = dot >= 0 ? track.providerTrackId.slice(dot + 1).toLowerCase() : 'file';
  return {
    label: ext.toUpperCase(),
    isVideo: ext === 'mp4' || ext === 'webm',
  };
}

function detectClientMediaDurationMs(file: File): Promise<number | null> {
  if (typeof window === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let settled = false;
    const objectUrl = URL.createObjectURL(file);
    const media = document.createElement('video');
    media.preload = 'metadata';

    const finish = (value: number | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      media.onloadedmetadata = null;
      media.onerror = null;
      media.removeAttribute('src');
      URL.revokeObjectURL(objectUrl);
      resolve(value);
    };

    const timeoutId = window.setTimeout(() => finish(null), 1500);

    media.onloadedmetadata = () => {
      const duration = media.duration;
      if (Number.isFinite(duration) && duration > 0) {
        finish(Math.round(duration * 1000));
      } else {
        finish(null);
      }
    };

    media.onerror = () => finish(null);

    try {
      media.src = objectUrl;
    } catch {
      finish(null);
    }
  });
}

function TrackThumbnail({
  track,
  sizeClass = 'h-10 w-10 rounded-lg',
}: {
  track: Pick<TrackDTO, 'title' | 'artworkUrl' | 'provider' | 'providerTrackId'>;
  sizeClass?: string;
}) {
  if (track.artworkUrl) {
    return (
      <img
        src={track.artworkUrl}
        alt={track.title}
        className={`${sizeClass} object-cover shrink-0`}
      />
    );
  }

  const badge = getUploadBadge(track);
  if (badge) {
    return (
      <div
        className={`${sizeClass} bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center justify-center shrink-0`}
      >
        {badge.isVideo ? <Film className="h-4 w-4" /> : <Music className="h-4 w-4" />}
      </div>
    );
  }

  return <div className={`${sizeClass} bg-white/[0.06] shrink-0`} />;
}

const LOCAL_POPULAR_KEYWORDS = [
  'lofi hip hop beats',
  'lofi chill study music',
  'synthwave retro mix',
  'acoustic guitar covers',
  'bollywood lofi remix',
  'arijit singh hits',
  'english pop hits',
  'indie chill playlist',
  'late night jazz',
  'piano relaxation',
  'workout phonk mix',
  'edm festival mix',
  'kpop dance hits',
  'deep house sunset',
];

function isDirectUrlInput(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return lower.startsWith('http://') || lower.startsWith('https://') || lower.includes('youtu.be/') || lower.includes('youtube.com/');
}

function renderHighlightedKeyword(keyword: string, query: string) {
  const q = query.trim();
  if (!q) return keyword;
  const idx = keyword.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return keyword;
  const before = keyword.slice(0, idx);
  const match = keyword.slice(idx, idx + q.length);
  const after = keyword.slice(idx + q.length);
  return (
    <>
      {before}
      <span className="font-semibold text-emerald-300">{match}</span>
      {after}
    </>
  );
}

export function SearchAndQueuePanel({
  room,
  role,
  currentUserId,
  currentTrack = null,
  isPlaying = false,
  playedTracks = [],
  queue,
  canUseAccountPlaylists = false,
  onAddTrack,
  onSuggestTrack,
  onRemoveItem,
  onReorderItem,
}: SearchAndQueuePanelProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MusicSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [suggestNotice, setSuggestNotice] = useState<string | null>(null);
  const [addingId, setAddingId] = useState<string | null>(null);

  // Account-only playlists drawer & save modal
  const [playlistsOpen, setPlaylistsOpen] = useState(false);
  const [savedPlaylists, setSavedPlaylists] = useState<SavedPlaylistDTO[]>([]);
  const [loadingPlaylists, setLoadingPlaylists] = useState(false);
  const [playlistsError, setPlaylistsError] = useState<string | null>(null);
  const [queueingPlaylistId, setQueueingPlaylistId] = useState<string | null>(null);
  const [saveModalTracks, setSaveModalTracks] = useState<MusicSearchResult[] | null>(null);
  const [saveModalLabel, setSaveModalLabel] = useState<string | undefined>(undefined);

  const [remoteSuggestions, setRemoteSuggestions] = useState<string[]>([]);
  const [recentKeywords, setRecentKeywords] = useState<string[]>([]);
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [activeSuggestionIdx, setActiveSuggestionIdx] = useState(-1);

  const debounceRef = useRef<number | null>(null);
  const suggestDebounceRef = useRef<number | null>(null);
  const searchSeqRef = useRef(0);
  const suggestSeqRef = useRef(0);
  const suppressSuggestUntilChangeRef = useRef(false);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const canAdd = canAddToQueue(role, room);
  const canSuggest = !canAdd && Boolean(onSuggestTrack);
  const canSearch = canAdd || canSuggest;
  const canReorder = canReorderQueue(role, room);

  useEffect(() => {
    if (!canAdd && playlistsOpen) {
      setPlaylistsOpen(false);
    }
  }, [canAdd, playlistsOpen]);

  const recordRecentKeyword = useCallback((kw: string) => {
    const clean = kw.trim();
    if (!clean || isDirectUrlInput(clean)) return;
    setRecentKeywords((prev) => [clean, ...prev.filter((k) => k.toLowerCase() !== clean.toLowerCase())].slice(0, 8));
  }, []);

  const displayedSuggestions = useMemo(() => {
    const trimmed = query.trim();
    const lower = trimmed.toLowerCase();
    if (!canSearch || !trimmed || isDirectUrlInput(trimmed)) return [];

    const seen = new Set<string>();
    const combined: string[] = [];
    const push = (candidate: string) => {
      const clean = candidate.replace(/\s+/g, ' ').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      combined.push(clean);
    };

    for (const kw of remoteSuggestions) {
      if (kw.toLowerCase().includes(lower)) {
        push(kw);
      }
      if (combined.length >= 7) break;
    }

    if (combined.length < 7) {
      const localPool = [
        ...recentKeywords,
        ...(currentTrack ? [currentTrack.title, currentTrack.artist] : []),
        ...queue.flatMap((q) => [q.track.title, q.track.artist]),
        ...playedTracks.flatMap((q) => [q.track.title, q.track.artist]),
        ...LOCAL_POPULAR_KEYWORDS,
      ];
      for (const item of localPool) {
        if (item.toLowerCase().includes(lower)) {
          push(item);
          if (combined.length >= 7) break;
        }
      }
    }

    if (combined.length < 6) {
      for (const suffix of ['song', 'songs', 'music', 'lyrics', 'lofi', 'remix']) {
        if (!lower.includes(suffix)) {
          push(`${trimmed} ${suffix}`);
          if (combined.length >= 6) break;
        }
      }
    }

    return combined;
  }, [query, canSearch, remoteSuggestions, recentKeywords, currentTrack, queue, playedTracks]);

  const runSearch = useCallback(
    async (trimmed: string) => {
      const seq = ++searchSeqRef.current;
      recordRecentKeyword(trimmed);
      setSearching(true);
      setSearchError(null);
      try {
        const res = await api.searchMusic(trimmed, 10);
        if (searchSeqRef.current !== seq) return;
        setResults(res.results);
        if (res.results.length === 0) {
          setSearchError('No embeddable YouTube tracks found for that query.');
        }
      } catch (err) {
        if (searchSeqRef.current !== seq) return;
        setResults([]);
        setSearchError(err instanceof Error ? err.message : 'Music search failed');
      } finally {
        if (searchSeqRef.current === seq) {
          setSearching(false);
        }
      }
    },
    [recordRecentKeyword],
  );

  useEffect(() => {
    function handleDocMouseDown(e: MouseEvent) {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSuggestionsOpen(false);
        setActiveSuggestionIdx(-1);
      }
    }
    document.addEventListener('mousedown', handleDocMouseDown);
    return () => document.removeEventListener('mousedown', handleDocMouseDown);
  }, []);

  useEffect(() => {
    if (suggestDebounceRef.current !== null) {
      window.clearTimeout(suggestDebounceRef.current);
      suggestDebounceRef.current = null;
    }

    const trimmed = query.trim();
    if (!canSearch || trimmed.length === 0 || isDirectUrlInput(trimmed)) {
      suggestSeqRef.current += 1;
      setRemoteSuggestions([]);
      setSuggestionsOpen(false);
      setActiveSuggestionIdx(-1);
      return;
    }

    if (suppressSuggestUntilChangeRef.current) {
      return;
    }

    const seq = ++suggestSeqRef.current;
    suggestDebounceRef.current = window.setTimeout(() => {
      suggestDebounceRef.current = null;
      void api
        .suggestMusicKeywords(trimmed, 7)
        .then((res) => {
          if (suggestSeqRef.current !== seq) return;
          setRemoteSuggestions(Array.isArray(res?.suggestions) ? res.suggestions : []);
        })
        .catch(() => {
          if (suggestSeqRef.current !== seq) return;
          setRemoteSuggestions([]);
        });
    }, 150);

    return () => {
      if (suggestDebounceRef.current !== null) {
        window.clearTimeout(suggestDebounceRef.current);
        suggestDebounceRef.current = null;
      }
    };
  }, [query, canSearch]);

  useEffect(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }

    const trimmed = query.trim();
    if (!canSearch || trimmed.length === 0) {
      searchSeqRef.current += 1;
      setResults([]);
      setSearchError(null);
      setSearching(false);
      return;
    }

    if (!isDirectUrlInput(trimmed)) {
      return;
    }

    debounceRef.current = window.setTimeout(() => {
      debounceRef.current = null;
      void runSearch(trimmed);
    }, 350);

    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
    };
  }, [query, canSearch, runSearch]);

  async function selectKeywordSuggestion(keyword: string) {
    suppressSuggestUntilChangeRef.current = true;
    setSuggestionsOpen(false);
    setActiveSuggestionIdx(-1);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    setQuery(keyword);
    await runSearch(keyword);
  }

  function handleSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!suggestionsOpen || displayedSuggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => (prev + 1) % displayedSuggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestionIdx((prev) => (prev <= 0 ? displayedSuggestions.length - 1 : prev - 1));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setSuggestionsOpen(false);
      setActiveSuggestionIdx(-1);
    } else if (e.key === 'Enter' && activeSuggestionIdx >= 0) {
      const chosen = displayedSuggestions[activeSuggestionIdx];
      if (chosen) {
        e.preventDefault();
        void selectKeywordSuggestion(chosen);
      }
    }
  }

  async function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (!canSearch) return;
    setSuggestionsOpen(false);
    setActiveSuggestionIdx(-1);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const trimmed = query.trim();
    if (!trimmed) return;
    await runSearch(trimmed);
  }

  async function handleFileSelected(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !canAdd) return;

    setUploading(true);
    setSearchError(null);
    setUploadNotice(null);

    try {
      const durationMs = await detectClientMediaDurationMs(file);
      const uploaded = await api.uploadRoomMedia(room.id, file, durationMs);
      const added = await onAddTrack(uploaded.track);
      if (added) {
        setUploadNotice(`Shared "${uploaded.track.title}" with the room.`);
        window.setTimeout(() => setUploadNotice(null), 3500);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function handleAdd(track: MusicSearchResult) {
    setAddingId(track.providerTrackId);
    const ok = await onAddTrack(track);
    setAddingId(null);
    if (ok) {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      searchSeqRef.current += 1;
      setResults([]);
      setQuery('');
      setSearchError(null);
    }
  }

  async function handleSuggest(track: MusicSearchResult) {
    if (!onSuggestTrack) return;
    setAddingId(track.providerTrackId);
    const ok = await onSuggestTrack(track);
    setAddingId(null);
    if (ok) {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      searchSeqRef.current += 1;
      setResults([]);
      setQuery('');
      setSearchError(null);
      setSuggestNotice(`Suggested "${track.title}" in chat!`);
      window.setTimeout(() => setSuggestNotice(null), 3000);
    }
  }

  function toSearchResult(track: TrackDTO): MusicSearchResult {
    return {
      provider: track.provider,
      providerTrackId: track.providerTrackId,
      title: track.title,
      artist: track.artist,
      artworkUrl: track.artworkUrl,
      durationMs: track.durationMs,
      isEmbeddable: track.isEmbeddable,
    };
  }

  function openSaveTrackModal(track: MusicSearchResult) {
    setSaveModalTracks([track]);
    setSaveModalLabel(track.title);
  }

  function openSaveRoomQueueModal() {
    const allTracks: MusicSearchResult[] = [];
    const seen = new Set<string>();
    const append = (t: TrackDTO) => {
      const key = `${t.provider}:${t.providerTrackId}`;
      if (seen.has(key)) return;
      seen.add(key);
      allTracks.push(toSearchResult(t));
    };
    if (currentTrack) append(currentTrack);
    for (const item of queue) append(item.track);
    for (const item of playedTracks) append(item.track);
    if (allTracks.length === 0) return;
    setSaveModalTracks(allTracks);
    setSaveModalLabel(`Save ${allTracks.length} room ${allTracks.length === 1 ? 'track' : 'tracks'}`);
  }

  async function togglePlaylistsDrawer() {
    const nextOpen = !playlistsOpen;
    setPlaylistsOpen(nextOpen);
    if (!nextOpen) return;
    setLoadingPlaylists(true);
    setPlaylistsError(null);
    try {
      await ensureRegisteredBackendSession();
      const res = await api.listPlaylists();
      setSavedPlaylists(res.playlists);
    } catch (err) {
      setPlaylistsError(err instanceof Error ? err.message : 'Unable to load saved playlists.');
    } finally {
      setLoadingPlaylists(false);
    }
  }

  async function handleQueuePlaylistAll(playlist: SavedPlaylistDTO) {
    if (!canAdd || playlist.tracks.length === 0 || queueingPlaylistId) return;
    setQueueingPlaylistId(playlist.id);
    try {
      for (const item of playlist.tracks) {
        await onAddTrack(toSearchResult(item.track));
      }
      setPlaylistsOpen(false);
    } finally {
      setQueueingPlaylistId(null);
    }
  }

  return (
    <div className="glass-surface rounded-2xl flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3.5">
        <div className="flex items-center gap-2 min-w-0">
          <ListMusic className="h-4 w-4 text-emerald-400 shrink-0" />
          <h2 className="text-sm font-semibold text-white whitespace-nowrap">Shared Queue</h2>
          <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] font-mono tabular-nums text-zinc-300 shrink-0">
            {playedTracks.length + (currentTrack ? 1 : 0) + queue.length}
          </span>
        </div>
        <span className="rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300 whitespace-nowrap shrink-0">
          {QUEUE_MODE_LABELS[room.queueMode]}
        </span>
      </div>

      {/* Search & Media Upload Form */}
      <div className="border-b border-white/[0.06] p-3.5 space-y-2.5">
        <div ref={searchBoxRef} className="relative">
          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
              <input
                type="text"
                value={query}
                disabled={!canSearch}
                autoComplete="off"
                role="combobox"
                aria-expanded={suggestionsOpen && displayedSuggestions.length > 0}
                aria-controls="music-keyword-suggestions"
                aria-autocomplete="list"
                onFocus={() => {
                  if (query.trim().length > 0 && !suppressSuggestUntilChangeRef.current) {
                    setSuggestionsOpen(true);
                  }
                }}
                onClick={() => {
                  if (query.trim().length > 0 && !isDirectUrlInput(query)) {
                    suppressSuggestUntilChangeRef.current = false;
                    setSuggestionsOpen(true);
                  }
                }}
                onChange={(e) => {
                  suppressSuggestUntilChangeRef.current = false;
                  setQuery(e.target.value);
                  setActiveSuggestionIdx(-1);
                  setSuggestionsOpen(e.target.value.trim().length > 0);
                }}
                onKeyDown={handleSearchKeyDown}
                placeholder={
                  canAdd
                    ? 'Search song or paste YouTube URL...'
                    : canSuggest
                      ? 'Search a song to suggest in chat...'
                      : 'Host restricted queue additions'
                }
                aria-label="Search music or paste YouTube URL"
                className="w-full min-w-0 rounded-xl bg-obsidian-950/90 border border-white/[0.1] pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/60 disabled:opacity-50"
              />
            </div>
            <button
              type="submit"
              disabled={!canSearch || searching || !query.trim()}
              className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-40 shrink-0 whitespace-nowrap"
            >
              {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}
            </button>
          </form>

          {suggestionsOpen && displayedSuggestions.length > 0 && (
            <div
              id="music-keyword-suggestions"
              role="listbox"
              aria-label="Search keyword suggestions"
              className="mt-2 overflow-hidden rounded-xl border border-white/[0.12] bg-obsidian-900/95 shadow-xl"
            >
              <div className="flex items-center justify-between border-b border-white/[0.06] px-3 py-1.5 text-[10px] font-medium uppercase tracking-wider text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <Sparkles className="h-3 w-3 text-emerald-400" />
                  Keyword suggestions
                </span>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    setSuggestionsOpen(false);
                    setActiveSuggestionIdx(-1);
                  }}
                  className="text-[10px] font-medium text-zinc-400 hover:text-white normal-case"
                >
                  Hide
                </button>
              </div>
              <div className="max-h-40 overflow-y-auto py-1">
                {displayedSuggestions.map((keyword, idx) => {
                  const isActive = idx === activeSuggestionIdx;
                  return (
                    <button
                      key={keyword}
                      type="button"
                      role="option"
                      aria-label={keyword}
                      aria-selected={isActive}
                      onMouseDown={(e) => e.preventDefault()}
                      onMouseEnter={() => setActiveSuggestionIdx(idx)}
                      onClick={() => void selectKeywordSuggestion(keyword)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition ${
                        isActive
                          ? 'bg-emerald-500/15 text-white'
                          : 'text-zinc-200 hover:bg-white/[0.06]'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                        <span className="truncate">{renderHighlightedKeyword(keyword, query)}</span>
                      </span>
                      <span aria-hidden="true" className="text-[10px] text-zinc-500 shrink-0">
                        ↵
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {canAdd && (
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_MEDIA_TYPES}
              onChange={handleFileSelected}
              aria-label="Upload MP3 or MP4 file"
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex flex-1 min-w-0 items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.16] bg-white/[0.03] hover:bg-white/[0.07] hover:border-emerald-500/40 px-3 py-2 text-xs font-medium text-zinc-200 transition disabled:opacity-50 whitespace-nowrap"
            >
              {uploading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400 shrink-0" />
                  <span>Uploading media...</span>
                </>
              ) : (
                <>
                  <Upload className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span>Upload MP3 / MP4</span>
                  <span className="hidden sm:inline text-[10px] text-zinc-400 font-normal">· up to 500 MB</span>
                </>
              )}
            </button>

            {canUseAccountPlaylists && (
              <button
                type="button"
                onClick={() => void togglePlaylistsDrawer()}
                aria-expanded={playlistsOpen}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                  playlistsOpen
                    ? 'border-emerald-500/45 bg-emerald-500/15 text-emerald-300'
                    : 'border-white/[0.1] bg-white/[0.03] hover:bg-white/[0.07] text-zinc-200'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                <span>My Playlists</span>
              </button>
            )}
          </div>
        )}

        {canUseAccountPlaylists && (currentTrack || queue.length > 0 || playedTracks.length > 0) && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={openSaveRoomQueueModal}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-300 transition"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              <span>Save Queue to Playlist</span>
            </button>
          </div>
        )}

        {canAdd && canUseAccountPlaylists && playlistsOpen && (
          <div className="rounded-xl border border-emerald-500/25 bg-obsidian-950/90 p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-300">
                Your Saved Profile Playlists
              </span>
              <button
                type="button"
                onClick={() => setPlaylistsOpen(false)}
                aria-label="Close my playlists"
                className="rounded-lg p-1 text-zinc-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            {loadingPlaylists ? (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                <span>Loading playlists...</span>
              </div>
            ) : playlistsError ? (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
                {playlistsError}
              </div>
            ) : savedPlaylists.length === 0 ? (
              <p className="py-3 text-center text-[11px] text-zinc-500">
                No saved playlists yet. Save tracks or visit Playlists in the header to create one.
              </p>
            ) : (
              <div className="max-h-48 overflow-y-auto overflow-x-hidden space-y-2 pr-0.5 sm:pr-1">
                {savedPlaylists.map((pl) => (
                  <div
                    key={pl.id}
                    className="rounded-xl border border-white/[0.07] bg-white/[0.03] p-2.5 space-y-2 min-w-0"
                  >
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-semibold text-white">{pl.name}</div>
                        <div className="text-[10px] text-zinc-400">
                          {pl.trackCount} {pl.trackCount === 1 ? 'track' : 'tracks'}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={pl.tracks.length === 0 || queueingPlaylistId === pl.id}
                        onClick={() => void handleQueuePlaylistAll(pl)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 px-2 py-1 text-[10px] font-semibold text-emerald-300 transition disabled:opacity-40 shrink-0"
                      >
                        <Plus className="h-3 w-3" />
                        <span>{queueingPlaylistId === pl.id ? 'Adding...' : 'Queue All'}</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {!canAdd && (
          <p className="text-[11px] text-zinc-400">
            {room.queueMode === 'HOST_ONLY'
              ? 'Host Only mode: only the host can change songs. Search above to suggest a song in chat.'
              : 'Only the host can add songs or upload files right now.'}
          </p>
        )}

        {uploadNotice && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {uploadNotice}
          </div>
        )}

        {suggestNotice && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
            {suggestNotice}
          </div>
        )}

        {searchError && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
            {searchError}
          </div>
        )}
      </div>

      {/* Scrollable Video Suggestions + Played + Now Playing + Upcoming Queue List */}
      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden p-3 space-y-3">
        {searching && results.length === 0 && (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-white/[0.06] bg-obsidian-950/60 px-3 py-4 text-xs text-zinc-300">
            <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
            <span>Searching videos...</span>
          </div>
        )}

        {results.length > 0 && (
          <div className="space-y-2 rounded-xl bg-obsidian-950/80 border border-emerald-500/25 p-2.5 min-w-0 overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-1">
              <span className="text-[11px] font-semibold text-emerald-300">
                Video Results ({results.length})
              </span>
              <button
                type="button"
                onClick={() => setResults([])}
                className="text-[11px] text-zinc-400 hover:text-white shrink-0"
              >
                Clear
              </button>
            </div>
            <div className="space-y-2">
              {results.map((track) => (
                <div
                  key={track.providerTrackId}
                  className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 sm:p-2 hover:bg-white/[0.06] transition min-w-0"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <div className="relative w-16 sm:w-24 aspect-video shrink-0 overflow-hidden rounded-lg bg-obsidian-900 border border-white/[0.08]">
                      {track.artworkUrl ? (
                        <img
                          src={track.artworkUrl}
                          alt={track.title}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-500">
                          <Film className="h-4 w-4" />
                        </div>
                      )}
                      {track.durationMs && (
                        <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1 py-0.5 font-mono text-[9px] font-medium text-white">
                          {formatMs(track.durationMs)}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-xs font-medium leading-snug text-white break-words">
                        {track.title}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                        {track.artist}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-1.5 w-full sm:w-auto shrink-0">
                    {canUseAccountPlaylists && (
                      <button
                        type="button"
                        onClick={() => openSaveTrackModal(track)}
                        aria-label={`Save ${track.title} to playlist`}
                        title="Save to playlist"
                        className="rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] p-1.5 text-zinc-300 hover:text-emerald-300 transition shrink-0"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {canAdd ? (
                      <button
                        type="button"
                        disabled={addingId === track.providerTrackId}
                        onClick={() => void handleAdd(track)}
                        className="inline-flex flex-1 sm:flex-initial items-center justify-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 px-2.5 py-1.5 text-[11px] font-medium text-emerald-300 transition shrink-0 whitespace-nowrap"
                      >
                        <Plus className="h-3.5 w-3.5 shrink-0" />
                        <span>Add</span>
                      </button>
                    ) : canSuggest ? (
                      <button
                        type="button"
                        disabled={addingId === track.providerTrackId}
                        onClick={() => void handleSuggest(track)}
                        className="inline-flex flex-1 sm:flex-initial items-center justify-center gap-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.12] px-2.5 py-1.5 text-[11px] font-medium text-zinc-200 transition shrink-0 whitespace-nowrap"
                      >
                        <Send className="h-3 w-3 shrink-0" />
                        <span>Suggest</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {playedTracks.length === 0 && !currentTrack && queue.length === 0 ? (
          results.length === 0 && !searching ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <ListMusic className="h-8 w-8 text-zinc-600" />
              <p className="mt-2.5 text-sm font-medium text-zinc-300">Queue is empty</p>
              <p className="mt-1 text-xs text-zinc-500 max-w-[230px]">
                Search for tracks, paste a YouTube link, or upload an MP3/MP4 file to share with the room.
              </p>
            </div>
          ) : null
        ) : (
          <div className="space-y-2">
            {playedTracks.map((item) => {
              const badge = getUploadBadge(item.track);
              return (
                <div
                  key={`played-${item.id}`}
                  className="flex items-center gap-2.5 rounded-xl border border-white/[0.05] bg-white/[0.015] p-2.5 opacity-80 min-w-0"
                >
                  <TrackThumbnail track={item.track} />
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="truncate min-w-0 text-xs font-medium text-zinc-200">
                        {item.track.title}
                      </span>
                      {badge && (
                        <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
                          {badge.label}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-zinc-400">
                      {item.track.artist} · Played
                    </div>
                  </div>
                  {canAdd && (
                    <button
                      type="button"
                      disabled={addingId === item.track.providerTrackId}
                      onClick={() => void onAddTrack(item.track)}
                      title="Queue again"
                      aria-label={`Play ${item.track.title} again`}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-white/[0.04] hover:bg-white/[0.1] px-2 py-1 text-[11px] font-medium text-zinc-300 hover:text-white transition shrink-0"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Again</span>
                    </button>
                  )}
                </div>
              );
            })}

            {currentTrack && (
              <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 min-w-0">
                <TrackThumbnail track={currentTrack} />
                <div className="min-w-0 flex-1 overflow-hidden">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="truncate min-w-0 text-xs font-semibold text-white">
                      {currentTrack.title}
                    </span>
                    {(() => {
                      const badge = getUploadBadge(currentTrack);
                      return badge ? (
                        <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-200">
                          {badge.label}
                        </span>
                      ) : null;
                    })()}
                  </div>
                  <div className="truncate text-[11px] text-emerald-300">
                    {currentTrack.artist} · {isPlaying ? 'Now Playing' : 'Paused'}
                  </div>
                </div>
                {canUseAccountPlaylists && (
                  <button
                    type="button"
                    onClick={() => openSaveTrackModal(toSearchResult(currentTrack))}
                    aria-label={`Save ${currentTrack.title} to playlist`}
                    title="Save to playlist"
                    className="rounded-lg border border-emerald-500/30 bg-emerald-500/15 hover:bg-emerald-500/25 p-1.5 text-emerald-200 transition shrink-0"
                  >
                    <BookmarkPlus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}

            {queue.map((item, idx) => {
              const canRemove = canRemoveQueueItem(role, currentUserId, item.addedById, room);
              const badge = getUploadBadge(item.track);
              return (
                <div
                  key={item.id}
                  className="group flex items-center gap-2.5 rounded-xl border border-white/[0.06] bg-white/[0.025] p-2.5 hover:bg-white/[0.05] transition min-w-0"
                >
                  <span className="w-5 text-center font-mono text-[11px] text-zinc-500 shrink-0">
                    {idx + 1}
                  </span>
                  <TrackThumbnail track={item.track} />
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
                    {canUseAccountPlaylists && (
                      <button
                        type="button"
                        onClick={() => openSaveTrackModal(toSearchResult(item.track))}
                        aria-label={`Save ${item.track.title} to playlist`}
                        title="Save to playlist"
                        className="p-1 rounded-md text-zinc-400 hover:text-emerald-300 hover:bg-emerald-500/10 transition"
                      >
                        <BookmarkPlus className="h-3.5 w-3.5" />
                      </button>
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
            })}
          </div>
        )}
      </div>

      {canUseAccountPlaylists && (
        <SaveToPlaylistModal
          open={Boolean(saveModalTracks)}
          tracks={saveModalTracks ?? []}
          contextLabel={saveModalLabel}
          onClose={() => {
            setSaveModalTracks(null);
            setSaveModalLabel(undefined);
          }}
        />
      )}
    </div>
  );
}

