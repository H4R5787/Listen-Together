import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ALLOWED_REACTIONS,
  isAllowedGiphyStickerUrl,
  parseStickerMessage,
  type ChatMessageDTO,
  type GiphyStickerDTO,
} from '@listen-together/shared';
import { MessageCircle, Music2, Plus, Search, Send, SmilePlus, X } from 'lucide-react';
import { api } from '../../lib/api';

const YOUTUBE_URL_REGEX =
  /https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?[^\s)]+|shorts\/[^\s)]+)|youtu\.be\/[^\s)]+)/i;

interface ChatPanelProps {
  messages: ChatMessageDTO[];
  currentUserId: string | undefined;
  isHost?: boolean;
  isHostOnlyMode?: boolean;
  onSendMessage: (message: string) => Promise<boolean>;
  onSendSticker?: (sticker: GiphyStickerDTO) => Promise<boolean>;
  onSendReaction: (emoji: string) => void;
  onQueueSuggestedUrl?: (url: string) => Promise<boolean>;
}

export function ChatPanel({
  messages,
  currentUserId,
  isHost = false,
  isHostOnlyMode = false,
  onSendMessage,
  onSendSticker,
  onSendReaction,
  onQueueSuggestedUrl,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [suggestMode, setSuggestMode] = useState(false);
  const [sending, setSending] = useState(false);
  const [queuingMsgId, setQueuingMsgId] = useState<string | null>(null);

  // GIPHY Sticker picker state
  const [stickerOpen, setStickerOpen] = useState(false);
  const [stickerQuery, setStickerQuery] = useState('');
  const [stickers, setStickers] = useState<GiphyStickerDTO[]>([]);
  const [loadingStickers, setLoadingStickers] = useState(false);
  const [stickerError, setStickerError] = useState<string | null>(null);
  const [sendingStickerId, setSendingStickerId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (!stickerOpen) return;

    let cancelled = false;
    const trimmed = stickerQuery.trim();
    const timer = window.setTimeout(
      async () => {
        setLoadingStickers(true);
        setStickerError(null);
        try {
          const res = trimmed
            ? await api.searchStickers(trimmed, 24)
            : await api.getTrendingStickers(24);
          if (!cancelled) {
            setStickers(res.stickers);
          }
        } catch (err) {
          if (!cancelled) {
            setStickers([]);
            setStickerError(
              err instanceof Error ? err.message : 'Unable to load GIPHY stickers right now.',
            );
          }
        } finally {
          if (!cancelled) {
            setLoadingStickers(false);
          }
        }
      },
      trimmed ? 280 : 0,
    );

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [stickerOpen, stickerQuery]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const payload =
      suggestMode && !trimmed.toLowerCase().startsWith('🎵')
        ? `🎵 Song suggestion: ${trimmed}`
        : trimmed;

    setSending(true);
    const ok = await onSendMessage(payload);
    setSending(false);
    if (ok) {
      setText('');
      setSuggestMode(false);
    }
  }

  async function handlePickSticker(sticker: GiphyStickerDTO) {
    if (!onSendSticker || sendingStickerId) return;
    setSendingStickerId(sticker.id);
    const ok = await onSendSticker(sticker);
    setSendingStickerId(null);
    if (ok) {
      setStickerOpen(false);
    }
  }

  async function handleQueueFromChat(msgId: string, url: string) {
    if (!onQueueSuggestedUrl) return;
    setQueuingMsgId(msgId);
    await onQueueSuggestedUrl(url);
    setQueuingMsgId(null);
  }

  return (
    <div className="glass-surface rounded-2xl flex flex-col flex-1 min-h-[280px] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] px-4 py-3">
        <div className="flex items-center gap-2 shrink-0">
          <MessageCircle className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white whitespace-nowrap">Room Chat</h2>
        </div>

        {/* Reaction Quick Bar */}
        <div className="flex items-center gap-0.5 sm:gap-1 flex-wrap">
          {ALLOWED_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              onClick={() => onSendReaction(emoji)}
              aria-label={`React with ${emoji}`}
              className="rounded-lg px-1.5 py-1 text-sm hover:bg-white/[0.1] active:scale-110 transition"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
        {messages.length === 0 ? (
          <div className="py-10 text-center text-xs text-zinc-500">
            {isHostOnlyMode && !isHost
              ? 'Chat with the room or suggest a song for the host to play!'
              : 'Say hello, send a sticker, or drop a reaction while listening!'}
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = msg.senderId === currentUserId;
            const parsedSticker = msg.sticker ?? parseStickerMessage(msg.message);
            const validSticker =
              parsedSticker && isAllowedGiphyStickerUrl(parsedSticker.url) ? parsedSticker : null;
            const urlMatch = validSticker ? null : YOUTUBE_URL_REGEX.exec(msg.message);
            const suggestedUrl = urlMatch?.[0] ?? null;

            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
              >
                <span className="text-[10px] text-zinc-500 mb-0.5 px-1">
                  {msg.senderName}
                </span>
                {validSticker ? (
                  <div
                    className={`rounded-2xl p-1.5 border ${
                      isOwn
                        ? 'bg-emerald-500/10 border-emerald-500/25'
                        : 'bg-white/[0.03] border-white/[0.06]'
                    }`}
                  >
                    <img
                      src={validSticker.url}
                      alt={validSticker.title}
                      loading="lazy"
                      className="h-28 w-28 object-contain rounded-xl"
                    />
                  </div>
                ) : (
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words ${
                      isOwn
                        ? 'bg-emerald-500/20 border border-emerald-500/30 text-emerald-50'
                        : 'bg-white/[0.05] border border-white/[0.08] text-zinc-200'
                    }`}
                  >
                    <div>{msg.message}</div>
                    {isHost && suggestedUrl && onQueueSuggestedUrl && (
                      <button
                        type="button"
                        disabled={queuingMsgId === msg.id}
                        onClick={() => void handleQueueFromChat(msg.id, suggestedUrl)}
                        className="mt-2 inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/30 px-2 py-1 text-[11px] font-medium text-emerald-300 transition disabled:opacity-50"
                      >
                        <Plus className="h-3 w-3" />
                        <span>{queuingMsgId === msg.id ? 'Adding...' : 'Add to Queue'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {stickerOpen && (
        <div
          aria-label="GIPHY Sticker Picker"
          className="border-t border-white/[0.08] bg-obsidian-950/95 p-3 space-y-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                value={stickerQuery}
                onChange={(e) => setStickerQuery(e.target.value)}
                placeholder="Search GIPHY stickers..."
                aria-label="Search GIPHY stickers"
                className="w-full rounded-lg border border-white/[0.1] bg-obsidian-900 pl-8 pr-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => setStickerOpen(false)}
              aria-label="Close sticker picker"
              className="rounded-lg p-1.5 text-zinc-400 hover:text-white hover:bg-white/[0.08] transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {loadingStickers ? (
            <div className="grid grid-cols-4 gap-2 py-2">
              {Array.from({ length: 8 }).map((_, idx) => (
                <div key={idx} className="h-16 rounded-lg bg-white/[0.05] animate-pulse" />
              ))}
            </div>
          ) : stickerError ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-3 text-[11px] text-amber-200 text-center">
              {stickerError}
            </div>
          ) : stickers.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500">
              No stickers found. Try another keyword.
            </p>
          ) : (
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 max-h-44 overflow-y-auto pr-1">
              {stickers.map((sticker) => (
                <button
                  key={sticker.id}
                  type="button"
                  disabled={sendingStickerId === sticker.id}
                  onClick={() => void handlePickSticker(sticker)}
                  aria-label={`Send sticker ${sticker.title}`}
                  title={sticker.title}
                  className="flex h-16 items-center justify-center rounded-lg border border-white/[0.06] bg-white/[0.03] hover:bg-white/[0.09] hover:border-emerald-500/40 p-1 transition disabled:opacity-50"
                >
                  <img
                    src={sticker.previewUrl}
                    alt={sticker.title}
                    loading="lazy"
                    className="h-full w-full object-contain"
                  />
                </button>
              ))}
            </div>
          )}

          <div className="flex items-center justify-between text-[10px] text-zinc-500">
            <span>{stickerQuery.trim() ? 'Search results' : 'Trending stickers'}</span>
            <span>Powered by GIPHY</span>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="border-t border-white/[0.06] p-3 space-y-2">
        {!isHost && (
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSuggestMode((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                suggestMode
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/[0.08] bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Music2 className="h-3 w-3" />
              <span>{suggestMode ? 'Suggesting song' : 'Suggest a song'}</span>
            </button>
            {isHostOnlyMode && (
              <span className="text-[10px] text-zinc-500">Host picks songs</span>
            )}
          </div>
        )}

        <div className="flex items-center gap-2 min-w-0">
          {onSendSticker && (
            <button
              type="button"
              onClick={() => setStickerOpen((prev) => !prev)}
              aria-label="Send sticker"
              aria-expanded={stickerOpen}
              title="Send GIPHY sticker"
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition ${
                stickerOpen
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-white/[0.1] bg-obsidian-950/90 text-zinc-300 hover:text-white hover:bg-white/[0.08]'
              }`}
            >
              <SmilePlus className="h-4 w-4" />
            </button>
          )}
          <input
            type="text"
            maxLength={500}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              suggestMode
                ? 'Type song name or YouTube link...'
                : isHostOnlyMode && !isHost
                  ? 'Chat or suggest a song...'
                  : 'Message the room...'
            }
            aria-label="Chat message"
            className="flex-1 min-w-0 rounded-xl bg-obsidian-950/90 border border-white/[0.1] px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/60"
          />
          <button
            type="submit"
            disabled={!text.trim() || sending}
            aria-label="Send message"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 transition disabled:opacity-40"
          >
            <Send className="h-4 w-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
