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
import type { MusicSearchResult, SavedPlaylistDTO } from '@listen-together/shared';
import {
  Film,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../../lib/api';
import { formatMs } from '../../lib/format';
import {
  ACCEPTED_MEDIA_TYPES,
  buildKeywordSuggestions,
  detectClientMediaDurationMs,
  isDirectUrlInput,
} from '../../lib/musicHelpers';
import { ensureRegisteredBackendSession } from '../../stores/firebaseAuthStore';

interface ProfileMusicFinderProps {
  playlists: SavedPlaylistDTO[];
  selectedPlaylist: SavedPlaylistDTO | null;
  onSelectPlaylist: (playlistId: string) => void;
  onAddTracks: (
    tracks: MusicSearchResult[],
    options?: { quickPlaylistName?: string },
  ) => Promise<void>;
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

export function ProfileMusicFinder({
  playlists,
  selectedPlaylist,
  onSelectPlaylist,
  onAddTracks,
}: ProfileMusicFinderProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MusicSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);
  const [addingKey, setAddingKey] = useState<string | null>(null);
  const [quickPlaylistName, setQuickPlaylistName] = useState('');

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

  const recordRecentKeyword = useCallback((kw: string) => {
    const clean = kw.trim();
    if (!clean || isDirectUrlInput(clean)) return;
    setRecentKeywords((prev) =>
      [clean, ...prev.filter((k) => k.toLowerCase() !== clean.toLowerCase())].slice(0, 8),
    );
  }, []);

  const displayedSuggestions = useMemo(
    () =>
      buildKeywordSuggestions({
        query,
        remoteSuggestions,
        recentKeywords,
        enabled: true,
      }),
    [query, remoteSuggestions, recentKeywords],
  );

  const runSearch = useCallback(
    async (rawQuery: string) => {
      const trimmed = rawQuery.trim();
      if (!trimmed) return;
      const seq = ++searchSeqRef.current;
      recordRecentKeyword(trimmed);
      setSearching(true);
      setSearchError(null);
      try {
        await ensureRegisteredBackendSession();
        if (isDirectUrlInput(trimmed) && typeof api.resolveMusicUrl === 'function') {
          const resolved = await api.resolveMusicUrl(trimmed);
          if (searchSeqRef.current !== seq) return;
          setResults([resolved.track]);
        } else {
          const res = await api.searchMusic(trimmed, 10);
          if (searchSeqRef.current !== seq) return;
          setResults(res.results);
          if (res.results.length === 0) {
            setSearchError('No embeddable music videos found for that query.');
          }
        }
      } catch (err) {
        if (searchSeqRef.current !== seq) return;
        setResults([]);
        setSearchError(err instanceof Error ? err.message : 'Unable to search songs.');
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
    if (trimmed.length === 0 || isDirectUrlInput(trimmed)) {
      suggestSeqRef.current += 1;
      setRemoteSuggestions([]);
      setSuggestionsOpen(false);
      setActiveSuggestionIdx(-1);
      return;
    }

    if (suppressSuggestUntilChangeRef.current) {
      return;
    }

    if (typeof api.suggestMusicKeywords !== 'function') {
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
  }, [query]);

  useEffect(() => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }

    const trimmed = query.trim();
    if (trimmed.length === 0) {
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
  }, [query, runSearch]);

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

  async function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setSuggestionsOpen(false);
    setActiveSuggestionIdx(-1);
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const trimmed = query.trim();
    if (!trimmed || searching) return;
    await runSearch(trimmed);
  }

  async function handleAddSingleTrack(track: MusicSearchResult) {
    const key = `${track.provider}:${track.providerTrackId}`;
    if (addingKey) return;
    setAddingKey(key);
    setSearchError(null);
    try {
      await onAddTracks([track], {
        quickPlaylistName: quickPlaylistName.trim() || undefined,
      });
      setQuickPlaylistName('');
    } finally {
      setAddingKey(null);
    }
  }

  async function handleFilesSelected(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0 || uploading) return;

    setUploading(true);
    setSearchError(null);
    setUploadNotice(null);

    try {
      await ensureRegisteredBackendSession();
      const uploadedTracks: MusicSearchResult[] = [];
      for (const file of files) {
        const durationMs = await detectClientMediaDurationMs(file);
        const uploaded = await api.uploadPlaylistMedia(file, durationMs);
        uploadedTracks.push(uploaded.track);
      }
      if (uploadedTracks.length > 0) {
        await onAddTracks(uploadedTracks, {
          quickPlaylistName: quickPlaylistName.trim() || undefined,
        });
        setQuickPlaylistName('');
        setUploadNotice(
          uploadedTracks.length === 1
            ? `Uploaded "${uploadedTracks[0]!.title}" and added it to your playlist.`
            : `Uploaded ${uploadedTracks.length} media files to your playlist.`,
        );
        window.setTimeout(() => setUploadNotice(null), 4000);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'File upload failed');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-3 border-b border-white/[0.06] pb-5 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 min-w-0">
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-white">
            Search Music or Upload MP3 / MP4
          </h2>
          <p className="text-xs text-zinc-400 break-words leading-snug">
            {selectedPlaylist
              ? `Search outside music, paste a YouTube URL, or upload audio/video files to "${selectedPlaylist.name}".`
              : 'Search outside music or upload MP3/MP4 files to add directly to a new playlist.'}
          </p>
        </div>

        {playlists.length > 1 && (
          <div className="flex items-center gap-2 w-full sm:w-auto min-w-0 sm:max-w-[230px]">
            <label htmlFor="profile-target-playlist" className="text-[11px] text-zinc-400 shrink-0">
              Target:
            </label>
            <select
              id="profile-target-playlist"
              value={selectedPlaylist?.id ?? ''}
              onChange={(e) => onSelectPlaylist(e.target.value)}
              className="flex-1 sm:flex-initial min-w-0 w-full sm:max-w-[180px] truncate rounded-lg border border-white/[0.1] bg-obsidian-950 px-2.5 py-1.5 text-xs text-white focus:border-emerald-400/60 focus:outline-none"
            >
              {playlists.map((pl) => (
                <option key={pl.id} value={pl.id}>
                  {pl.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!selectedPlaylist && (
        <div className="min-w-0">
          <label htmlFor="quick-playlist-name" className="sr-only">
            New playlist name for added tracks
          </label>
          <input
            id="quick-playlist-name"
            type="text"
            maxLength={64}
            value={quickPlaylistName}
            onChange={(e) => setQuickPlaylistName(e.target.value)}
            placeholder="Optional playlist name (defaults to 'My Playlist' when adding)"
            className="w-full min-w-0 rounded-xl border border-white/[0.1] bg-obsidian-950/80 px-3.5 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
          />
        </div>
      )}

      {/* Room-style search bar with live keyword suggestions */}
      <div ref={searchBoxRef} className="relative min-w-0">
        <form onSubmit={handleSearchSubmit} className="flex items-stretch gap-2 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
            <input
              id="profile-song-search"
              type="text"
              value={query}
              autoComplete="off"
              role="combobox"
              aria-expanded={suggestionsOpen && displayedSuggestions.length > 0}
              aria-controls="profile-music-keyword-suggestions"
              aria-autocomplete="list"
              aria-label="Search music or paste YouTube URL"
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
              placeholder="Search music or paste a YouTube URL..."
              className="w-full min-w-0 rounded-xl border border-white/[0.1] bg-obsidian-950/90 pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!query.trim() || searching}
            className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 sm:px-4 py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-40 shrink-0 whitespace-nowrap"
          >
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Search'}
          </button>
        </form>

        {suggestionsOpen && displayedSuggestions.length > 0 && (
          <div
            id="profile-music-keyword-suggestions"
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
                    className={`flex w-full min-w-0 items-center justify-between gap-2 px-3 py-1.5 text-left text-xs transition ${
                      isActive
                        ? 'bg-emerald-500/15 text-white'
                        : 'text-zinc-200 hover:bg-white/[0.06]'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0 flex-1">
                      <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      <span className="truncate min-w-0">{renderHighlightedKeyword(keyword, query)}</span>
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

      {/* MP3 / MP4 Upload Button */}
      <div className="flex items-center gap-2 min-w-0">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ACCEPTED_MEDIA_TYPES}
          onChange={handleFilesSelected}
          aria-label="Upload MP3 or MP4 file"
          className="hidden"
        />
        <button
          type="button"
          disabled={uploading}
          onClick={() => fileInputRef.current?.click()}
          className="flex w-full min-w-0 items-center justify-center gap-2 rounded-xl border border-dashed border-white/[0.16] bg-white/[0.03] hover:bg-white/[0.07] hover:border-emerald-500/40 px-3.5 py-2.5 text-xs font-medium text-zinc-200 transition disabled:opacity-50"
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
              <span className="hidden sm:inline text-[10px] text-zinc-400 font-normal">
                · MP3, MP4, M4A, WAV, OGG, WebM (up to 500 MB)
              </span>
            </>
          )}
        </button>
      </div>

      {uploadNotice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200 break-words min-w-0">
          {uploadNotice}
        </div>
      )}

      {searchError && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200 break-words min-w-0">
          {searchError}
        </div>
      )}

      {searching && results.length === 0 && (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-white/[0.06] bg-obsidian-950/60 px-3 py-4 text-xs text-zinc-300">
          <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
          <span>Searching music...</span>
        </div>
      )}

      {results.length > 0 && (
        <div className="rounded-xl border border-emerald-500/25 bg-obsidian-950/90 p-2.5 space-y-2 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-1">
            <span className="text-[11px] font-semibold text-emerald-300">
              Search Results ({results.length})
            </span>
            <button
              type="button"
              onClick={() => setResults([])}
              className="text-[11px] text-zinc-400 hover:text-white shrink-0"
            >
              Clear
            </button>
          </div>
          <div className="max-h-60 overflow-y-auto overflow-x-hidden space-y-2 sm:space-y-1.5 pr-0.5 sm:pr-1">
            {results.map((track) => {
              const key = `${track.provider}:${track.providerTrackId}`;
              return (
                <div
                  key={key}
                  className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3 rounded-xl border border-white/[0.06] bg-white/[0.02] p-2.5 sm:p-2 hover:bg-white/[0.05] transition min-w-0"
                >
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <div className="relative w-16 sm:w-20 aspect-video shrink-0 overflow-hidden rounded-lg bg-obsidian-900 border border-white/[0.08]">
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
                        <span className="absolute bottom-0.5 right-0.5 rounded bg-black/80 px-1 py-0.5 font-mono text-[9px] font-medium text-white">
                          {formatMs(track.durationMs)}
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-xs font-medium leading-snug text-white break-words">
                        {track.title}
                      </div>
                      <div className="truncate text-[11px] text-zinc-400">{track.artist}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={addingKey === key}
                    onClick={() => void handleAddSingleTrack(track)}
                    className="inline-flex w-full sm:w-auto items-center justify-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 sm:px-2.5 py-2 sm:py-1.5 text-[11px] font-medium text-emerald-300 transition shrink-0 whitespace-nowrap disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {addingKey === key
                        ? 'Adding...'
                        : selectedPlaylist
                          ? 'Add'
                          : 'Create & Add'}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
