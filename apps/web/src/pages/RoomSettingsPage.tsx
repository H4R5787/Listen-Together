import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { QueueMode, RoomDTO, RoomPrivacy } from '@listen-together/shared';
import { ArrowLeft, Settings } from 'lucide-react';
import { Navbar } from '../components/layout/Navbar';
import { api } from '../lib/api';
import { useAuthStore } from '../stores/authStore';

export function RoomSettingsPage() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  const [room, setRoom] = useState<RoomDTO | null>(null);
  const [name, setName] = useState('');
  const [privacy, setPrivacy] = useState<RoomPrivacy>('PRIVATE');
  const [queueMode, setQueueMode] = useState<QueueMode>('FCFS');
  const [voteSkipThreshold, setVoteSkipThreshold] = useState(60);
  const [allowParticipantControl, setAllowParticipantControl] = useState(true);
  const [allowParticipantQueue, setAllowParticipantQueue] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!roomId) return;
    api
      .getRoomSnapshot(roomId)
      .then((snap) => {
        setRoom(snap.room);
        setName(snap.room.name);
        setPrivacy(snap.room.privacy);
        setQueueMode(snap.room.queueMode);
        setVoteSkipThreshold(snap.room.voteSkipThreshold);
        setAllowParticipantControl(snap.room.allowParticipantControl);
        setAllowParticipantQueue(snap.room.allowParticipantQueue);
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Unable to load settings');
      })
      .finally(() => setLoading(false));
  }, [roomId]);

  const isHost = Boolean(room && user && room.ownerId === user.id);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!roomId || !isHost) return;

    setSaving(true);
    setError(null);
    try {
      await api.updateRoomSettings(roomId, {
        name: name.trim(),
        privacy,
        queueMode,
        voteSkipThreshold,
        allowParticipantControl,
        allowParticipantQueue,
      });
      navigate(`/room/${roomId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100 flex flex-col">
      <Navbar />
      <main className="mx-auto w-full max-w-xl px-4 py-10 sm:px-6">
        <Link
          to={roomId ? `/room/${roomId}` : '/'}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white mb-4"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to room
        </Link>

        <div className="glass-surface rounded-3xl p-6 sm:p-8">
          <div className="flex items-center gap-2.5">
            <Settings className="h-5 w-5 text-emerald-400" />
            <h1 className="text-xl font-bold text-white">Room Settings</h1>
          </div>

          {loading ? (
            <p className="mt-6 text-sm text-zinc-400">Loading room settings...</p>
          ) : error && !room ? (
            <p className="mt-6 text-sm text-rose-400">{error}</p>
          ) : (
            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Room Name</label>
                <input
                  type="text"
                  disabled={!isHost}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl bg-obsidian-900 border border-white/[0.1] px-3.5 py-2.5 text-sm text-white disabled:opacity-60"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Privacy</label>
                  <select
                    disabled={!isHost}
                    value={privacy}
                    onChange={(e) => setPrivacy(e.target.value as RoomPrivacy)}
                    className="w-full rounded-xl bg-obsidian-900 border border-white/[0.1] px-3 py-2.5 text-sm text-white disabled:opacity-60"
                  >
                    <option value="PRIVATE">Private</option>
                    <option value="UNLISTED">Unlisted</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Queue Mode</label>
                  <select
                    disabled={!isHost}
                    value={queueMode}
                    onChange={(e) => setQueueMode(e.target.value as QueueMode)}
                    className="w-full rounded-xl bg-obsidian-900 border border-white/[0.1] px-3 py-2.5 text-sm text-white disabled:opacity-60"
                  >
                    <option value="FCFS">First Come, First Served</option>
                    <option value="TAKE_TURNS">Take Turns</option>
                    <option value="VOTE_SKIP">Vote to Skip</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="text-zinc-300">Vote-to-skip threshold</span>
                  <span className="font-mono text-emerald-400">{voteSkipThreshold}%</span>
                </div>
                <input
                  type="range"
                  min={25}
                  max={100}
                  step={5}
                  disabled={!isHost}
                  value={voteSkipThreshold}
                  onChange={(e) => setVoteSkipThreshold(Number(e.target.value))}
                  className="w-full accent-emerald-500"
                />
              </div>

              <label className="flex items-center justify-between text-sm text-zinc-200">
                <span>Allow participants to control playback</span>
                <input
                  type="checkbox"
                  disabled={!isHost}
                  checked={allowParticipantControl}
                  onChange={(e) => setAllowParticipantControl(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>

              <label className="flex items-center justify-between text-sm text-zinc-200">
                <span>Allow participants to add to queue</span>
                <input
                  type="checkbox"
                  disabled={!isHost}
                  checked={allowParticipantQueue}
                  onChange={(e) => setAllowParticipantQueue(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>

              {error && <p className="text-xs text-rose-400">{error}</p>}

              {isHost && (
                <button
                  type="submit"
                  disabled={saving}
                  className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-3 text-sm font-semibold text-zinc-950 transition disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Settings'}
                </button>
              )}
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
