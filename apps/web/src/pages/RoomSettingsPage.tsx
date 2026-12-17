import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  MAX_ROOM_PARTICIPANTS,
  MIN_ROOM_PARTICIPANTS,
  ROOM_CAPACITY_PRESETS,
  type QueueMode,
  type RoomDTO,
  type RoomPrivacy,
} from '@listen-together/shared';
import { ArrowLeft, Settings, Users } from 'lucide-react';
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
  const [maxParticipants, setMaxParticipants] = useState(10);
  const [participantCount, setParticipantCount] = useState(1);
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
        setMaxParticipants(snap.room.maxParticipants ?? 10);
        setParticipantCount(snap.participants.length);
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
    const isHostOnly = queueMode === 'HOST_ONLY';
    try {
      await api.updateRoomSettings(roomId, {
        name: name.trim(),
        privacy,
        queueMode,
        voteSkipThreshold,
        maxParticipants: Math.min(
          MAX_ROOM_PARTICIPANTS,
          Math.max(MIN_ROOM_PARTICIPANTS, Number(maxParticipants) || 10),
        ),
        allowParticipantControl: isHostOnly ? false : allowParticipantControl,
        allowParticipantQueue: isHostOnly ? false : allowParticipantQueue,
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
                    <option value="HOST_ONLY">Host Only</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1.5">
                  <span className="flex items-center gap-1.5 text-zinc-300">
                    <Users className="h-3.5 w-3.5 text-emerald-400" />
                    Max People in Room
                  </span>
                  <span className="font-mono text-zinc-400">
                    {participantCount} / {maxParticipants} in room
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {ROOM_CAPACITY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={!isHost}
                      onClick={() => setMaxParticipants(preset)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-60 ${
                        maxParticipants === preset
                          ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                          : 'border-white/[0.08] bg-white/[0.03] text-zinc-300 hover:bg-white/[0.08]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                  <input
                    type="number"
                    min={Math.max(MIN_ROOM_PARTICIPANTS, participantCount)}
                    max={MAX_ROOM_PARTICIPANTS}
                    disabled={!isHost}
                    value={maxParticipants}
                    onChange={(e) => setMaxParticipants(Number(e.target.value))}
                    className="ml-auto w-20 rounded-xl bg-obsidian-900 border border-white/[0.1] px-3 py-1.5 text-center font-mono text-xs text-white disabled:opacity-60"
                  />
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
                  disabled={!isHost || queueMode === 'HOST_ONLY'}
                  value={voteSkipThreshold}
                  onChange={(e) => setVoteSkipThreshold(Number(e.target.value))}
                  className="w-full accent-emerald-500 disabled:opacity-60"
                />
              </div>

              <label className="flex items-center justify-between text-sm text-zinc-200">
                <span>Allow participants to control playback</span>
                <input
                  type="checkbox"
                  disabled={!isHost || queueMode === 'HOST_ONLY'}
                  checked={queueMode === 'HOST_ONLY' ? false : allowParticipantControl}
                  onChange={(e) => setAllowParticipantControl(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>

              <label className="flex items-center justify-between text-sm text-zinc-200">
                <span>Allow participants to add to queue</span>
                <input
                  type="checkbox"
                  disabled={!isHost || queueMode === 'HOST_ONLY'}
                  checked={queueMode === 'HOST_ONLY' ? false : allowParticipantQueue}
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
