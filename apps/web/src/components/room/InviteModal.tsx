import { useState } from 'react';
import { Check, Copy, Link2, X } from 'lucide-react';
import { formatInviteCode } from '../../lib/format';

interface InviteModalProps {
  open: boolean;
  roomName: string;
  inviteCode: string;
  onClose: () => void;
}

export function InviteModal({ open, roomName, inviteCode, onClose }: InviteModalProps) {
  const [copiedField, setCopiedField] = useState<'link' | 'code' | null>(null);

  if (!open) return null;

  const formattedCode = formatInviteCode(inviteCode);
  const inviteLink = `${window.location.origin}/join/${inviteCode}`;

  async function copyText(text: string, field: 'link' | 'code') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Fallback ignored in restricted contexts.
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Invite Friends"
    >
      <div className="glass-elevated w-full max-w-md rounded-2xl p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Link2 className="h-5 w-5 text-emerald-400" />
            <h2 className="text-lg font-semibold text-white">Invite Friends</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-zinc-400 hover:text-white p-1 rounded-lg transition"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mt-2 text-sm text-zinc-400">
          Share this private invite link or room code to listen together in{' '}
          <span className="text-zinc-200 font-medium">{roomName}</span>.
        </p>

        <div className="mt-5 space-y-4">
          <div>
            <span className="block text-xs font-medium text-zinc-400 mb-1.5">Invitation Link</span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={inviteLink}
                className="flex-1 rounded-xl bg-obsidian-950 border border-white/[0.1] px-3 py-2 text-xs font-mono text-zinc-200"
              />
              <button
                type="button"
                onClick={() => copyText(inviteLink, 'link')}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition"
              >
                {copiedField === 'link' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedField === 'link' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-zinc-400 mb-1.5">Room Code</span>
            <div className="flex items-center gap-2">
              <div className="flex-1 rounded-xl bg-obsidian-950 border border-white/[0.1] px-3.5 py-2.5 text-sm font-mono tracking-widest text-emerald-300">
                {formattedCode}
              </div>
              <button
                type="button"
                onClick={() => copyText(formattedCode, 'code')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.05] hover:bg-white/[0.1] px-3.5 py-2.5 text-xs font-medium text-white transition"
              >
                {copiedField === 'code' ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedField === 'code' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
