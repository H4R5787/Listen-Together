import { useEffect, useState, type FormEvent } from 'react';
import {
  MAX_ROOM_PARTICIPANTS,
  MIN_ROOM_PARTICIPANTS,
  ROOM_CAPACITY_PRESETS,
  type QueueMode,
  type RoomDTO,
  type RoomPrivacy,
} from '@listen-together/shared';
import { Settings, Trash2, Users, X } from 'lucide-react';
import { api } from '../../lib/api';
import { ConfirmDialog } from '../common/ConfirmDialog';

interface RoomSettingsModalProps {
  open: boolean;
  room: RoomDTO;
  participantCount?: number;
  isHost: boolean;
  onClose: () => void;
  onUpdated: (room: RoomDTO) => void;
  onLeaveRoom: () => void;
  onRoomClosed: () => void;
}

export function RoomSettingsModal({
  open,
  room,
  participantCount = 1,
  isHost,
  onClose,
  onUpdated,
  onLeaveRoom,
  onRoomClosed,
}: RoomSettingsModalProps) {
  const [name, setName] = useState(room.name);
  const [privacy, setPrivacy] = useState<RoomPrivacy>(room.privacy);
  const [queueMode, setQueueMode] = useState<QueueMode>(room.queueMode);
  const [voteSkipThreshold, setVoteSkipThreshold] = useState(room.voteSkipThreshold);
  const [maxParticipants, setMaxParticipants] = useState(room.maxParticipants ?? 10);
  const [allowParticipantControl, setAllowParticipantControl] = useState(
    room.allowParticipantControl,
  );
  const [allowParticipantQueue, setAllowParticipantQueue] = useState(
    room.allowParticipantQueue,
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(room.name);
    setPrivacy(room.privacy);
    setQueueMode(room.queueMode);
    setVoteSkipThreshold(room.voteSkipThreshold);
    setMaxParticipants(room.maxParticipants ?? 10);
    setAllowParticipantControl(room.allowParticipantControl);
    setAllowParticipantQueue(room.allowParticipantQueue);
    setError(null);
  }, [open, room]);

  if (!open) return null;

  const isHostOnly = queueMode === 'HOST_ONLY';

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!isHost) return;
    setSaving(true);
    setError(null);
    try {
      const res = await api.updateRoomSettings(room.id, {
        name: name.trim(),
        privacy,
        queueMode,
        voteSkipThreshold,
        maxParticipants: Math.min(
          MAX_ROOM_PARTICIPANTS,
          Math.max(MIN_ROOM_PARTICIPANTS, Number(maxParticipants) || room.maxParticipants || 10),
        ),
        allowParticipantControl: isHostOnly ? false : allowParticipantControl,
        allowParticipantQueue: isHostOnly ? false : allowParticipantQueue,
      });
      onUpdated(res.room);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update settings');
    } finally {
      setSaving(false);
    }
  }

  async function handleCloseRoom() {
    setClosing(true);
    try {
      await api.closeRoom(room.id);
      setConfirmCloseOpen(false);
      onRoomClosed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close room');
      setConfirmCloseOpen(false);
    } finally {
      setClosing(false);
    }
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Room Settings"
      >
        <div className="glass-elevated w-full max-w-lg rounded-2xl p-6 max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Settings className="h-5 w-5 text-emerald-400" />
              <h2 className="text-lg font-semibold text-white">Room Settings</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="text-zinc-400 hover:text-white p-1 rounded-lg transition"
              aria-label="Close settings"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <form onSubmit={handleSave} className="mt-5 space-y-4">
            <div>
              <label htmlFor="settings-room-name" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Room Name
              </label>
              <input
                id="settings-room-name"
                type="text"
                maxLength={64}
                disabled={!isHost}
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl bg-obsidian-950 border border-white/[0.1] px-3.5 py-2 text-sm text-white disabled:opacity-60"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="settings-privacy" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Privacy
                </label>
                <select
                  id="settings-privacy"
                  disabled={!isHost}
                  value={privacy}
                  onChange={(e) => setPrivacy(e.target.value as RoomPrivacy)}
                  className="w-full rounded-xl bg-obsidian-950 border border-white/[0.1] px-3 py-2 text-sm text-white disabled:opacity-60"
                >
                  <option value="PRIVATE">Private (Invite code)</option>
                  <option value="UNLISTED">Unlisted (Direct link)</option>
                </select>
              </div>

              <div>
                <label htmlFor="settings-queue-mode" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Queue Mode
                </label>
                <select
                  id="settings-queue-mode"
                  disabled={!isHost}
                  value={queueMode}
                  onChange={(e) => setQueueMode(e.target.value as QueueMode)}
                  className="w-full rounded-xl bg-obsidian-950 border border-white/[0.1] px-3 py-2 text-sm text-white disabled:opacity-60"
                >
                  <option value="FCFS">First Come, First Served</option>
                  <option value="TAKE_TURNS">Take Turns</option>
                  <option value="VOTE_SKIP">Vote to Skip</option>
                  <option value="HOST_ONLY">Host Only</option>
                </select>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label
                  htmlFor="settings-max-participants"
                  className="flex items-center gap-1.5 font-medium text-zinc-300"
                >
                  <Users className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Max People in Room</span>
                </label>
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
                  id="settings-max-participants"
                  type="number"
                  min={Math.max(MIN_ROOM_PARTICIPANTS, participantCount)}
                  max={MAX_ROOM_PARTICIPANTS}
                  disabled={!isHost}
                  value={maxParticipants}
                  onChange={(e) => setMaxParticipants(Number(e.target.value))}
                  className="ml-auto w-20 rounded-xl bg-obsidian-950 border border-white/[0.1] px-3 py-1.5 text-center font-mono text-xs text-white disabled:opacity-60"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-medium text-zinc-300">Vote-to-skip threshold</span>
                <span className="font-mono text-emerald-400">{voteSkipThreshold}%</span>
              </div>
              <input
                type="range"
                min={25}
                max={100}
                step={5}
                disabled={!isHost || isHostOnly}
                value={voteSkipThreshold}
                onChange={(e) => setVoteSkipThreshold(Number(e.target.value))}
                className="w-full accent-emerald-500 disabled:opacity-60"
              />
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-obsidian-950/60 p-3.5 space-y-3">
              {isHostOnly && (
                <p className="text-xs text-amber-200">
                  Host Only mode: only the host can control playback, skip, or manage the queue. Listeners can chat and suggest songs.
                </p>
              )}
              <label className="flex items-center justify-between text-sm text-zinc-200 cursor-pointer">
                <span>Allow participants to control playback</span>
                <input
                  type="checkbox"
                  disabled={!isHost || isHostOnly}
                  checked={isHostOnly ? false : allowParticipantControl}
                  onChange={(e) => setAllowParticipantControl(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
              <label className="flex items-center justify-between text-sm text-zinc-200 cursor-pointer">
                <span>Allow participants to add to queue</span>
                <input
                  type="checkbox"
                  disabled={!isHost || isHostOnly}
                  checked={isHostOnly ? false : allowParticipantQueue}
                  onChange={(e) => setAllowParticipantQueue(e.target.checked)}
                  className="h-4 w-4 accent-emerald-500"
                />
              </label>
            </div>

            {error && <p className="text-xs text-rose-400">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/[0.06]">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onLeaveRoom}
                  className="rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.1] px-3.5 py-2 text-xs font-medium text-zinc-200 transition"
                >
                  Leave Room
                </button>
                {isHost && (
                  <button
                    type="button"
                    onClick={() => setConfirmCloseOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-3.5 py-2 text-xs font-medium text-rose-300 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Close Room
                  </button>
                )}
              </div>

              {isHost && (
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Changes'}
                </button>
              )}
            </div>
          </form>
        </div>
      </div>

      <ConfirmDialog
        open={confirmCloseOpen}
        title="Close listening room?"
        description="This will immediately disconnect all listeners and end the room session for everyone."
        confirmLabel="Close Room"
        destructive
        isLoading={closing}
        onConfirm={handleCloseRoom}
        onCancel={() => setConfirmCloseOpen(false)}
      />
    </>
  );
}
