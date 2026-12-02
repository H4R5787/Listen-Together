import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ALLOWED_REACTIONS, type ChatMessageDTO } from '@listen-together/shared';
import { MessageCircle, Send } from 'lucide-react';

interface ChatPanelProps {
  messages: ChatMessageDTO[];
  currentUserId: string | undefined;
  onSendMessage: (message: string) => Promise<boolean>;
  onSendReaction: (emoji: string) => void;
}

export function ChatPanel({
  messages,
  currentUserId,
  onSendMessage,
  onSendReaction,
}: ChatPanelProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    setSending(true);
    const ok = await onSendMessage(trimmed);
    setSending(false);
    if (ok) {
      setText('');
    }
  }

  return (
    <div className="glass-surface rounded-2xl flex flex-col flex-1 min-h-[280px] overflow-hidden">
      <div className="flex items-center justify-between border-b border-white/[0.06] px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4 text-emerald-400" />
          <h2 className="text-sm font-semibold text-white">Room Chat</h2>
        </div>

        {/* Reaction Quick Bar */}
        <div className="flex items-center gap-1">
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
            Say hello or drop a reaction while listening!
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = msg.senderId === currentUserId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}
              >
                <span className="text-[10px] text-zinc-500 mb-0.5 px-1">
                  {msg.senderName}
                </span>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words ${
                    isOwn
                      ? 'bg-emerald-500/20 border border-emerald-500/30 text-emerald-50'
                      : 'bg-white/[0.05] border border-white/[0.08] text-zinc-200'
                  }`}
                >
                  {msg.message}
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={handleSubmit} className="border-t border-white/[0.06] p-3 flex gap-2">
        <input
          type="text"
          maxLength={500}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Message the room..."
          aria-label="Chat message"
          className="flex-1 rounded-xl bg-obsidian-950/90 border border-white/[0.1] px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/60"
        />
        <button
          type="submit"
          disabled={!text.trim() || sending}
          aria-label="Send message"
          className="inline-flex items-center justify-center rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 py-2 text-zinc-950 transition disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
