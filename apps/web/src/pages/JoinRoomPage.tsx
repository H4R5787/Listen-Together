import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, KeyRound } from 'lucide-react';
import { Navbar } from '../components/layout/Navbar';
import { api } from '../lib/api';
import { formatInviteCode } from '../lib/format';
import { useAuthStore } from '../stores/authStore';

export function JoinRoomPage() {
  const { inviteCode: paramCode } = useParams<{ inviteCode?: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const setSession = useAuthStore((s) => s.setSession);

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [inviteCode, setInviteCode] = useState(paramCode ? formatInviteCode(paramCode) : '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user?.displayName && !displayName) {
      setDisplayName(user.displayName);
    }
  }, [user?.displayName, displayName]);

  useEffect(() => {
    if (paramCode) {
      setInviteCode(formatInviteCode(paramCode));
    }
  }, [paramCode]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const trimmedUser = displayName.trim();
    const trimmedCode = inviteCode.trim();

    if (!trimmedUser) {
      setError('Please enter your display name.');
      return;
    }
    if (!trimmedCode) {
      setError('Please enter an invite code.');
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

      const { room } = await api.joinRoomByCode(trimmedCode);
      navigate(`/room/${room.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to join room');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100 flex flex-col">
      <Navbar />

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="glass-surface w-full max-w-md rounded-3xl p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Join a Listening Room</h1>
              <p className="text-sm text-zinc-400">
                Enter your invite code or open a friend&apos;s link.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div>
              <label htmlFor="join-display-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Your Display Name
              </label>
              <input
                id="join-display-name"
                type="text"
                maxLength={32}
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g., Jordan"
                className="w-full rounded-xl bg-obsidian-900 border border-white/[0.1] px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/60"
              />
            </div>

            <div>
              <label htmlFor="join-invite-code" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Room Invite Code
              </label>
              <input
                id="join-invite-code"
                type="text"
                maxLength={32}
                required
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="e.g., ABCDE-FGHIJ"
                className="w-full rounded-xl bg-obsidian-900 border border-white/[0.1] px-3.5 py-2.5 font-mono text-sm tracking-wider text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-400/60"
              />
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
              {submitting ? 'Joining room...' : 'Join Room'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
