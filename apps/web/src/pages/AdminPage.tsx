import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import type {
  AdminDashboardDTO,
  AdminRoomDetailDTO,
  AdminRoomSummaryDTO,
  QueueMode,
  RoomPrivacy,
} from '@listen-together/shared';
import {
  Crown,
  DoorOpen,
  Lock,
  Pause,
  Play,
  RefreshCw,
  Search,
  Send,
  SkipBack,
  SkipForward,
  Trash2,
  UserMinus,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes, formatInviteCode, formatUptime } from '../lib/format';
import { useAdminStore } from '../stores/adminStore';
import { useAuthStore } from '../stores/authStore';

type AdminTab = 'overview' | 'rooms' | 'users';
type RoomFilter = 'all' | 'active' | 'playing' | 'closed';
type UserFilter = 'all' | 'connected' | 'hosts';
type InspectorTab = 'people' | 'queue' | 'chat' | 'controls';

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const QUEUE_MODE_TEXT: Record<QueueMode, string> = {
  FCFS: 'First Come, First Served',
  TAKE_TURNS: 'Take Turns',
  VOTE_SKIP: 'Vote to Skip',
  HOST_ONLY: 'Host Only',
};

export function AdminPage() {
  const navigate = useNavigate();
  const { adminToken, adminProfile, clearAdminToken } = useAdminStore();
  const setUserSession = useAuthStore((s) => s.setSession);

  const [dashboard, setDashboard] = useState<AdminDashboardDTO | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [roomFilter, setRoomFilter] = useState<RoomFilter>('all');
  const [userFilter, setUserFilter] = useState<UserFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('people');
  const [roomDetail, setRoomDetail] = useState<AdminRoomDetailDTO | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);

  const [confirmRoomAction, setConfirmRoomAction] = useState<{
    roomId: string;
    mode: 'close' | 'delete';
  } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [announcementText, setAnnouncementText] = useState('');
  const [editMaxParticipants, setEditMaxParticipants] = useState<number>(10);
  const [editQueueMode, setEditQueueMode] = useState<QueueMode>('FCFS');
  const [editPrivacy, setEditPrivacy] = useState<RoomPrivacy>('PRIVATE');
  const [editAllowControl, setEditAllowControl] = useState<boolean>(true);
  const [editAllowQueue, setEditAllowQueue] = useState<boolean>(true);

  const fetchOverview = useCallback(
    async (silent = false) => {
      if (!adminToken) return;
      if (!silent) setLoadingData(true);
      setDataError(null);
      try {
        const res = await api.getAdminOverview(adminToken);
        setDashboard(res);
      } catch (err) {
        setDataError(err instanceof Error ? err.message : 'Failed to load admin overview');
      } finally {
        if (!silent) setLoadingData(false);
      }
    },
    [adminToken],
  );

  const filteredRooms = useMemo(() => {
    if (!dashboard) return [];
    const q = searchQuery.trim().toLowerCase();
    return dashboard.rooms.filter((room) => {
      if (roomFilter === 'active' && room.isClosed) return false;
      if (roomFilter === 'playing' && (!room.isPlaying || room.isClosed)) return false;
      if (roomFilter === 'closed' && !room.isClosed) return false;

      if (!q) return true;
      return (
        room.name.toLowerCase().includes(q) ||
        room.hostName.toLowerCase().includes(q) ||
        room.inviteCode.toLowerCase().includes(q) ||
        room.participants.some((p) => p.displayName.toLowerCase().includes(q)) ||
        (room.currentTrackTitle?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [dashboard, roomFilter, searchQuery]);

  const filteredUsers = useMemo(() => {
    if (!dashboard) return [];
    const q = searchQuery.trim().toLowerCase();
    return dashboard.users.filter((u) => {
      if (userFilter === 'connected' && !u.isConnected) return false;
      if (userFilter === 'hosts' && !u.isHost) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.roomNames.some((r) => r.toLowerCase().includes(q))
      );
    });
  }, [dashboard, userFilter, searchQuery]);

  const selectedRoom: AdminRoomSummaryDTO | null = useMemo(() => {
    if (!dashboard || dashboard.rooms.length === 0) return null;
    return (
      filteredRooms.find((r) => r.id === selectedRoomId) ??
      dashboard.rooms.find((r) => r.id === selectedRoomId) ??
      filteredRooms[0] ??
      dashboard.rooms[0] ??
      null
    );
  }, [dashboard, filteredRooms, selectedRoomId]);

  const fetchRoomDetail = useCallback(
    async (roomId: string, silent = false) => {
      if (!adminToken) return;
      if (!silent) setLoadingDetail(true);
      try {
        const detail = await api.getAdminRoomDetail(roomId, adminToken);
        setRoomDetail(detail);
      } catch {
        if (!silent) setRoomDetail(null);
      } finally {
        if (!silent) setLoadingDetail(false);
      }
    },
    [adminToken],
  );

  useEffect(() => {
    if (!adminToken) {
      setDashboard(null);
      setRoomDetail(null);
      return;
    }
    void fetchOverview(false);
    const id = window.setInterval(() => {
      void fetchOverview(true);
    }, 5000);
    return () => window.clearInterval(id);
  }, [adminToken, fetchOverview]);

  useEffect(() => {
    if (!adminToken || !selectedRoom?.id) {
      setRoomDetail(null);
      return;
    }
    void fetchRoomDetail(selectedRoom.id, false);
    const id = window.setInterval(() => {
      void fetchRoomDetail(selectedRoom.id, true);
    }, 5000);
    return () => window.clearInterval(id);
  }, [adminToken, selectedRoom?.id, fetchRoomDetail]);

  useEffect(() => {
    if (!roomDetail) return;
    setEditMaxParticipants(roomDetail.room.maxParticipants);
    setEditQueueMode(roomDetail.room.queueMode);
    setEditPrivacy(roomDetail.room.privacy);
    setEditAllowControl(roomDetail.room.allowParticipantControl);
    setEditAllowQueue(roomDetail.room.allowParticipantQueue);
  }, [roomDetail]);

  async function refreshAll(roomId?: string) {
    await fetchOverview(true);
    if (roomId) {
      await fetchRoomDetail(roomId, true);
    }
  }

  async function handleEnterRoom(roomId: string) {
    if (!adminToken) return;
    setBusyKey(`enter:${roomId}`);
    setDataError(null);
    try {
      const res = await api.enterAdminRoom(roomId, adminToken);
      setUserSession(res.user, res.token);
      navigate(`/room/${res.roomId}`);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Unable to enter room');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCloseRoom(roomId: string) {
    if (!adminToken) return;
    setBusyKey(`close:${roomId}`);
    setDataError(null);
    try {
      await api.closeAdminRoom(roomId, adminToken);
      setConfirmRoomAction(null);
      setActionNotice('Room closed.');
      await refreshAll(roomId);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Could not close room');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeleteRoom(roomId: string) {
    if (!adminToken) return;
    setBusyKey(`delete:${roomId}`);
    setDataError(null);
    try {
      await api.deleteAdminRoom(roomId, adminToken);
      setConfirmRoomAction(null);
      if (selectedRoomId === roomId) {
        setSelectedRoomId(null);
      }
      setRoomDetail(null);
      setActionNotice('Room permanently deleted.');
      await fetchOverview(true);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Could not delete room');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemoveParticipant(roomId: string, userId: string, displayName: string) {
    if (!adminToken) return;
    setBusyKey(`kick:${userId}`);
    setDataError(null);
    try {
      await api.removeAdminRoomParticipant(roomId, userId, adminToken);
      setActionNotice(`Removed ${displayName} from the room.`);
      await refreshAll(roomId);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Could not remove person from room');
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePromoteHost(roomId: string, userId: string, displayName: string) {
    if (!adminToken) return;
    setBusyKey(`host:${userId}`);
    setDataError(null);
    try {
      await api.promoteAdminRoomHost(roomId, userId, adminToken);
      setActionNotice(`${displayName} is now the room host.`);
      await refreshAll(roomId);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Could not transfer host role');
    } finally {
      setBusyKey(null);
    }
  }

  async function handlePlaybackAction(
    roomId: string,
    action: 'play' | 'pause' | 'skip' | 'previous',
  ) {
    if (!adminToken) return;
    setBusyKey(`playback:${action}`);
    setDataError(null);
    try {
      await api.controlAdminRoomPlayback(roomId, action, adminToken);
      await refreshAll(roomId);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Playback action failed');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemoveQueueItem(roomId: string, queueItemId: string) {
    if (!adminToken) return;
    setBusyKey(`queue:${queueItemId}`);
    setDataError(null);
    try {
      await api.removeAdminQueueItem(roomId, queueItemId, adminToken);
      setActionNotice('Track removed from queue.');
      await refreshAll(roomId);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Could not remove queue item');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDeleteMessage(roomId: string, messageId: string) {
    if (!adminToken) return;
    setBusyKey(`msg:${messageId}`);
    setDataError(null);
    try {
      await api.deleteAdminChatMessage(roomId, messageId, adminToken);
      setActionNotice('Message removed.');
      await refreshAll(roomId);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Could not delete message');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSendAnnouncement(e: FormEvent, roomId: string) {
    e.preventDefault();
    if (!adminToken) return;
    const text = announcementText.trim();
    if (!text) return;

    setBusyKey('announce');
    setDataError(null);
    try {
      await api.announceInAdminRoom(roomId, text, adminToken);
      setAnnouncementText('');
      setActionNotice('Announcement sent to room chat.');
      await refreshAll(roomId);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Could not send announcement');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveRoomSettings(e: FormEvent, roomId: string) {
    e.preventDefault();
    if (!adminToken) return;
    setBusyKey('settings');
    setDataError(null);
    try {
      await api.updateAdminRoomSettings(
        roomId,
        {
          maxParticipants: editMaxParticipants,
          queueMode: editQueueMode,
          privacy: editPrivacy,
          allowParticipantControl: editAllowControl,
          allowParticipantQueue: editAllowQueue,
        },
        adminToken,
      );
      setActionNotice('Room settings updated.');
      await refreshAll(roomId);
    } catch (err) {
      setDataError(err instanceof Error ? err.message : 'Could not update room settings');
    } finally {
      setBusyKey(null);
    }
  }

  if (!adminToken) {
    return <Navigate to="/login?redirect=/admin" replace />;
  }

  const overview = dashboard?.overview;
  const activeDetail = roomDetail && roomDetail.room.id === selectedRoom?.id ? roomDetail : null;

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100 flex flex-col">
      {/* Three-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-obsidian-950/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6">
          <Link
            to="/admin"
            onClick={() => setActiveTab('overview')}
            className="text-base font-semibold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Listen Together Admin
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`whitespace-nowrap shrink-0 transition ${
                activeTab === 'overview'
                  ? 'text-white underline underline-offset-8 decoration-emerald-400'
                  : 'hover:text-white'
              }`}
            >
              Overview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rooms')}
              className={`whitespace-nowrap shrink-0 transition ${
                activeTab === 'rooms'
                  ? 'text-white underline underline-offset-8 decoration-emerald-400'
                  : 'hover:text-white'
              }`}
            >
              Rooms & Hosts
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`whitespace-nowrap shrink-0 transition ${
                activeTab === 'users'
                  ? 'text-white underline underline-offset-8 decoration-emerald-400'
                  : 'hover:text-white'
              }`}
            >
              Users & Listeners
            </button>
            <Link to="/" className="hover:text-white transition whitespace-nowrap shrink-0">
              Open App
            </Link>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {adminProfile && (
              <span className="hidden sm:inline text-xs text-zinc-400 truncate max-w-[180px]">
                {adminProfile.email ?? adminProfile.username}
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                clearAdminToken();
                navigate('/login', { replace: true });
              }}
              className="rounded-lg border border-white/[0.12] bg-obsidian-900 hover:bg-white/[0.06] px-4 py-2 text-xs font-medium text-zinc-200 transition whitespace-nowrap shrink-0"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 space-y-6">
        {/* Page Heading + Action Controls */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-white">Application Overview</h1>
            <p className="mt-1 text-xs text-zinc-400">
              <span>Inspect rooms, enter live sessions, manage participants, and monitor usage</span>
              {overview && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="font-mono tabular-nums">
                    Updated {formatTimestamp(overview.generatedAt)}
                  </span>
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex md:hidden items-center gap-1 rounded-lg border border-white/[0.08] bg-obsidian-900 p-1">
              {(
                [
                  { id: 'overview', label: 'Overview' },
                  { id: 'rooms', label: 'Rooms' },
                  { id: 'users', label: 'Users' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                    activeTab === tab.id
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => void refreshAll(selectedRoom?.id)}
              disabled={loadingData}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-obsidian-900 hover:bg-white/[0.06] px-4 py-2 text-xs font-medium text-zinc-200 transition whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {dataError && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 flex items-center justify-between gap-4"
          >
            <span>{dataError}</span>
            <button
              type="button"
              onClick={() => setDataError(null)}
              className="text-rose-300 hover:text-white shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {actionNotice && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200 flex items-center justify-between gap-4">
            <span>{actionNotice}</span>
            <button
              type="button"
              onClick={() => setActionNotice(null)}
              className="text-emerald-300 hover:text-white shrink-0"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* KPI Summary Strip */}
        {loadingData && !dashboard ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-28 rounded-xl border border-white/[0.08] bg-obsidian-900 animate-pulse"
              />
            ))}
          </div>
        ) : overview ? (
          <>
            <section
              aria-label="Key application metrics"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
            >
              <div className="rounded-xl border border-white/[0.08] bg-obsidian-900 p-4">
                <div className="text-xs font-medium text-zinc-400">Active Hosts</div>
                <div className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">
                  {overview.activeHosts}
                </div>
                <div className="mt-1.5 text-xs text-zinc-400 tabular-nums">
                  <span>{overview.connectedHosts} connected now</span>
                  <span aria-hidden="true"> · </span>
                  <span>{overview.activeRooms} active rooms</span>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-obsidian-900 p-4">
                <div className="text-xs font-medium text-zinc-400">Connected People</div>
                <div className="mt-2 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                  {overview.connectedPeople}
                </div>
                <div className="mt-1.5 text-xs text-zinc-400 tabular-nums">
                  <span>{overview.liveSockets} live sockets</span>
                  <span aria-hidden="true"> · </span>
                  <span>{overview.totalUsers} total users</span>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-obsidian-900 p-4">
                <div className="text-xs font-medium text-zinc-400">Listening Rooms</div>
                <div className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">
                  {overview.activeRooms}
                </div>
                <div className="mt-1.5 text-xs text-zinc-400 tabular-nums">
                  <span>{overview.playingRooms} playing</span>
                  <span aria-hidden="true"> · </span>
                  <span>{overview.closedRooms} closed</span>
                </div>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-obsidian-900 p-4">
                <div className="text-xs font-medium text-zinc-400">App Usage</div>
                <div className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">
                  {overview.totalTracksHandled} tracks
                </div>
                <div className="mt-1.5 text-xs text-zinc-400 tabular-nums">
                  <span>{overview.totalChatMessages} chat msgs</span>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {formatBytes(overview.uploadedMediaBytes)} ({overview.uploadedMediaCount} uploads)
                  </span>
                </div>
              </div>
            </section>

            {/* Unboxed Server Usage Metadata Strip */}
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-y border-white/[0.06] py-3 text-xs text-zinc-400 tabular-nums">
              <span>
                Uptime:{' '}
                <strong className="font-mono text-zinc-200">
                  {formatUptime(overview.serverUptimeSeconds)}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Memory RSS:{' '}
                <strong className="font-mono text-zinc-200">{overview.memoryRssMb} MB</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Data Store:{' '}
                <strong className="font-medium text-zinc-200">
                  {overview.databaseMode === 'postgres' ? 'PostgreSQL' : 'In-Memory'}
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Queue Activity:{' '}
                <strong className="font-mono text-zinc-200">
                  {overview.tracksQueued} queued / {overview.tracksPlayed} played
                </strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Room Seats Occupied:{' '}
                <strong className="font-mono text-zinc-200">
                  {overview.totalParticipantsInActiveRooms}
                </strong>
              </span>
            </div>
          </>
        ) : null}

        {/* Search & Filter Toolbar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative w-full md:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Filter rooms, hosts, or users"
              placeholder="Search room, host, listener name, or song..."
              className="w-full rounded-lg border border-white/[0.1] bg-obsidian-900 pl-9 pr-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
            />
          </div>

          {activeTab !== 'users' ? (
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-obsidian-900 p-1 self-start">
              {(
                [
                  { id: 'all', label: 'All Rooms' },
                  { id: 'active', label: 'Active' },
                  { id: 'playing', label: 'Playing' },
                  { id: 'closed', label: 'Closed' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setRoomFilter(f.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                    roomFilter === f.id
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/[0.08] bg-obsidian-900 p-1 self-start">
              {(
                [
                  { id: 'all', label: 'All People' },
                  { id: 'connected', label: 'Connected Only' },
                  { id: 'hosts', label: 'Hosts Only' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setUserFilter(f.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition whitespace-nowrap shrink-0 ${
                    userFilter === f.id
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Rooms & Hosts Section */}
        {activeTab !== 'users' && (
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* Rooms Table */}
            <div className="lg:col-span-7 rounded-xl border border-white/[0.08] bg-obsidian-900 overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
                <h2 className="text-sm font-semibold text-white">
                  Rooms & Hosts ({filteredRooms.length})
                </h2>
                <span className="text-xs text-zinc-400">Click any room to inspect or enter</span>
              </div>

              {filteredRooms.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-medium text-zinc-300">No rooms match this filter</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    {dashboard?.rooms.length === 0
                      ? 'Rooms will appear here as soon as someone creates one.'
                      : 'Try clearing your search query or switching filters.'}
                  </p>
                  {(searchQuery || roomFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setRoomFilter('all');
                      }}
                      className="mt-4 rounded-lg border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2 text-xs font-medium text-white transition"
                    >
                      Reset Filters
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-white/[0.06] text-[11px] font-medium text-zinc-400">
                        <th className="py-2.5 px-4">Room</th>
                        <th className="py-2.5 px-3">Host</th>
                        <th className="py-2.5 px-3 text-right">People</th>
                        <th className="py-2.5 px-3">Playback</th>
                        <th className="py-2.5 px-3 text-right">State</th>
                        <th className="py-2.5 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05] text-xs">
                      {filteredRooms.map((room) => {
                        const isSelected = selectedRoom?.id === room.id;
                        return (
                          <tr
                            key={room.id}
                            onClick={() => setSelectedRoomId(room.id)}
                            className={`h-12 cursor-pointer transition ${
                              isSelected ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]'
                            }`}
                          >
                            <td className="py-2.5 px-4">
                              <div className="font-medium text-white truncate max-w-[160px]">
                                {room.name}
                              </div>
                              <div className="font-mono text-[11px] text-zinc-500">
                                {formatInviteCode(room.inviteCode)}
                                {room.privacy === 'PRIVATE' ? ' · Private' : ' · Unlisted'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-medium text-zinc-200 truncate max-w-[120px]">
                                {room.hostName}
                              </div>
                              <div className="text-[11px] text-zinc-500">
                                {room.hostConnected ? 'Online' : 'Offline'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-zinc-200">
                              {room.connectedCount}/{room.maxParticipants}
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="truncate max-w-[150px] text-zinc-200">
                                {room.currentTrackTitle ?? 'Idle'}
                              </div>
                              <div className="text-[11px] text-zinc-500 tabular-nums">
                                {room.queuedCount + room.playedCount} trk · {room.chatMessageCount} msg
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-right whitespace-nowrap">
                              <span
                                className={
                                  room.isClosed
                                    ? 'text-zinc-500'
                                    : room.isPlaying
                                      ? 'text-emerald-400 font-medium'
                                      : 'text-amber-300 font-medium'
                                }
                              >
                                {room.isClosed ? 'Closed' : room.isPlaying ? 'Playing' : 'Open'}
                              </span>
                            </td>
                            <td
                              className="py-2.5 px-4 text-right whitespace-nowrap"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {!room.isClosed ? (
                                <button
                                  type="button"
                                  disabled={busyKey === `enter:${room.id}`}
                                  onClick={() => void handleEnterRoom(room.id)}
                                  className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-2.5 py-1 text-[11px] font-medium text-emerald-300 transition disabled:opacity-50"
                                >
                                  <DoorOpen className="h-3 w-3" />
                                  <span>Enter</span>
                                </button>
                              ) : (
                                <span className="text-[11px] text-zinc-600">—</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Selected Room Control & Inspector */}
            <div className="lg:col-span-5 rounded-xl border border-white/[0.08] bg-obsidian-900 overflow-hidden">
              <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
                <h2 className="text-sm font-semibold text-white">Room Control & Inspector</h2>
                {selectedRoom && (
                  <span className="font-mono text-[11px] text-zinc-400">
                    {formatInviteCode(selectedRoom.inviteCode)}
                  </span>
                )}
              </div>

              {!selectedRoom ? (
                <div className="p-8 text-center text-xs text-zinc-500">
                  Select a room to inspect its host, connected people, queue, chat, and controls.
                </div>
              ) : (
                <div className="p-4 space-y-4">
                  {/* Room Summary & Primary Actions */}
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-semibold text-white truncate">
                          {selectedRoom.name}
                        </h3>
                        {selectedRoom.privacy === 'PRIVATE' && (
                          <Lock className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        <span>Host: {selectedRoom.hostName}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{QUEUE_MODE_TEXT[selectedRoom.queueMode]}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="tabular-nums">
                          {selectedRoom.connectedCount}/{selectedRoom.maxParticipants} online
                        </span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {!selectedRoom.isClosed && (
                        <button
                          type="button"
                          disabled={busyKey === `enter:${selectedRoom.id}`}
                          onClick={() => void handleEnterRoom(selectedRoom.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-50"
                        >
                          <DoorOpen className="h-3.5 w-3.5" />
                          <span>
                            {busyKey === `enter:${selectedRoom.id}` ? 'Entering...' : 'Enter Room'}
                          </span>
                        </button>
                      )}

                      {!selectedRoom.isClosed && (
                        <button
                          type="button"
                          onClick={() =>
                            setConfirmRoomAction({ roomId: selectedRoom.id, mode: 'close' })
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-2 text-xs font-medium text-amber-200 transition"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Close Room</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setConfirmRoomAction({ roomId: selectedRoom.id, mode: 'delete' })
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-2 text-xs font-medium text-rose-200 transition"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Delete Room</span>
                      </button>
                    </div>

                    {confirmRoomAction?.roomId === selectedRoom.id && (
                      <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                        <span className="text-xs text-rose-200">
                          {confirmRoomAction.mode === 'delete'
                            ? 'Permanently delete this room, queue, chat, and files?'
                            : 'Close this room and disconnect active listeners?'}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmRoomAction(null)}
                            className="rounded-md border border-white/[0.12] px-2.5 py-1 text-xs text-zinc-300 hover:text-white"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={
                              busyKey === `${confirmRoomAction.mode}:${selectedRoom.id}`
                            }
                            onClick={() =>
                              void (confirmRoomAction.mode === 'delete'
                                ? handleDeleteRoom(selectedRoom.id)
                                : handleCloseRoom(selectedRoom.id))
                            }
                            className="rounded-md bg-rose-500 hover:bg-rose-400 px-3 py-1 text-xs font-semibold text-white disabled:opacity-50"
                          >
                            {busyKey === `${confirmRoomAction.mode}:${selectedRoom.id}`
                              ? 'Working...'
                              : 'Confirm'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Inspector Sub-Tabs */}
                  <div className="grid grid-cols-4 gap-1 rounded-lg border border-white/[0.08] bg-obsidian-950 p-1">
                    {(
                      [
                        { id: 'people', label: `People (${selectedRoom.participants.length})` },
                        { id: 'queue', label: 'Queue' },
                        { id: 'chat', label: 'Chat' },
                        { id: 'controls', label: 'Settings' },
                      ] as const
                    ).map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setInspectorTab(t.id)}
                        className={`rounded-md py-1.5 px-1.5 text-[11px] font-medium transition truncate ${
                          inspectorTab === t.id
                            ? 'bg-white/[0.1] text-white'
                            : 'text-zinc-400 hover:text-white'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>

                  {loadingDetail && !activeDetail ? (
                    <div className="space-y-2 py-4">
                      <div className="h-9 rounded-lg bg-white/[0.04] animate-pulse" />
                      <div className="h-9 rounded-lg bg-white/[0.04] animate-pulse" />
                    </div>
                  ) : inspectorTab === 'people' ? (
                    /* People & Host Moderation */
                    <div className="space-y-2">
                      {selectedRoom.participants.length === 0 ? (
                        <p className="text-xs text-zinc-500 py-4 text-center">
                          No participants currently in this room.
                        </p>
                      ) : (
                        <div className="max-h-80 overflow-y-auto divide-y divide-white/[0.05] border-t border-white/[0.06]">
                          {selectedRoom.participants.map((person) => (
                            <div
                              key={person.id}
                              className="flex items-center justify-between gap-2 py-2.5 text-xs"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="font-medium text-white truncate">
                                    {person.displayName}
                                  </span>
                                  <span
                                    className={`text-[10px] font-medium ${
                                      person.isConnected ? 'text-emerald-400' : 'text-zinc-500'
                                    }`}
                                  >
                                    · {person.isConnected ? 'Online' : 'Offline'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-zinc-500 tabular-nums">
                                  {person.role === 'HOST' ? 'Host' : 'Listener'} · Last seen{' '}
                                  {formatTimestamp(person.lastSeenAt)}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                {person.role !== 'HOST' && !selectedRoom.isClosed && (
                                  <button
                                    type="button"
                                    title="Promote to host"
                                    disabled={busyKey === `host:${person.userId}`}
                                    onClick={() =>
                                      void handlePromoteHost(
                                        selectedRoom.id,
                                        person.userId,
                                        person.displayName,
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-2 py-1 text-[11px] text-zinc-200 transition disabled:opacity-50"
                                  >
                                    <Crown className="h-3 w-3 text-amber-300" />
                                    <span>Host</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  title="Remove person from room"
                                  disabled={busyKey === `kick:${person.userId}`}
                                  onClick={() =>
                                    void handleRemoveParticipant(
                                      selectedRoom.id,
                                      person.userId,
                                      person.displayName,
                                    )
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-1 text-[11px] text-rose-200 transition disabled:opacity-50"
                                >
                                  <UserMinus className="h-3 w-3" />
                                  <span>Remove</span>
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : inspectorTab === 'queue' ? (
                    /* Playback Controls & Queue Moderation */
                    <div className="space-y-4">
                      <div className="rounded-lg border border-white/[0.06] bg-obsidian-950 p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[11px] text-zinc-400">Now Playing</div>
                            <div className="text-xs font-medium text-white truncate">
                              {activeDetail?.playback?.currentTrack?.title ??
                                selectedRoom.currentTrackTitle ??
                                'Nothing playing'}
                            </div>
                          </div>
                          <span className="text-[11px] text-zinc-400 shrink-0">
                            {selectedRoom.isPlaying ? 'Playing' : 'Paused'}
                          </span>
                        </div>

                        {!selectedRoom.isClosed && (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyKey === 'playback:previous'}
                              onClick={() =>
                                void handlePlaybackAction(selectedRoom.id, 'previous')
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-obsidian-900 hover:bg-white/[0.08] px-2.5 py-1.5 text-[11px] text-zinc-200 transition disabled:opacity-50"
                            >
                              <SkipBack className="h-3.5 w-3.5" />
                              <span>Prev</span>
                            </button>
                            <button
                              type="button"
                              disabled={
                                busyKey === 'playback:play' || busyKey === 'playback:pause'
                              }
                              onClick={() =>
                                void handlePlaybackAction(
                                  selectedRoom.id,
                                  selectedRoom.isPlaying ? 'pause' : 'play',
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-md bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 transition disabled:opacity-50"
                            >
                              {selectedRoom.isPlaying ? (
                                <>
                                  <Pause className="h-3.5 w-3.5" />
                                  <span>Pause</span>
                                </>
                              ) : (
                                <>
                                  <Play className="h-3.5 w-3.5" />
                                  <span>Play</span>
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={busyKey === 'playback:skip'}
                              onClick={() => void handlePlaybackAction(selectedRoom.id, 'skip')}
                              className="inline-flex items-center gap-1 rounded-md border border-white/[0.1] bg-obsidian-900 hover:bg-white/[0.08] px-2.5 py-1.5 text-[11px] text-zinc-200 transition disabled:opacity-50"
                            >
                              <SkipForward className="h-3.5 w-3.5" />
                              <span>Skip</span>
                            </button>
                          </div>
                        )}
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-xs font-medium text-zinc-300 mb-2">
                          <span>Up Next ({activeDetail?.queue.length ?? selectedRoom.queuedCount})</span>
                          <span className="text-[11px] text-zinc-500 tabular-nums">
                            {activeDetail?.playedTracks.length ?? selectedRoom.playedCount} played
                          </span>
                        </div>
                        {!activeDetail || activeDetail.queue.length === 0 ? (
                          <p className="text-xs text-zinc-500 py-3">Queue is empty.</p>
                        ) : (
                          <div className="max-h-56 overflow-y-auto divide-y divide-white/[0.05] border-t border-white/[0.06]">
                            {activeDetail.queue.map((item, idx) => (
                              <div
                                key={item.id}
                                className="flex items-center justify-between gap-2 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="text-white truncate">
                                    {idx + 1}. {item.track.title}
                                  </div>
                                  <div className="text-[11px] text-zinc-500 truncate">
                                    Added by {item.addedByName} · {item.track.provider}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  disabled={busyKey === `queue:${item.id}`}
                                  onClick={() =>
                                    void handleRemoveQueueItem(selectedRoom.id, item.id)
                                  }
                                  className="rounded-md border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 px-2 py-1 text-[11px] text-rose-200 shrink-0 disabled:opacity-50"
                                >
                                  Remove
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : inspectorTab === 'chat' ? (
                    /* Chat Moderation, Announcements & Room Uploads */
                    <div className="space-y-4">
                      {!selectedRoom.isClosed && (
                        <form
                          onSubmit={(e) => void handleSendAnnouncement(e, selectedRoom.id)}
                          className="flex items-center gap-2"
                        >
                          <input
                            type="text"
                            maxLength={400}
                            value={announcementText}
                            onChange={(e) => setAnnouncementText(e.target.value)}
                            placeholder="Send admin announcement to room chat..."
                            className="flex-1 rounded-lg border border-white/[0.1] bg-obsidian-950 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                          />
                          <button
                            type="submit"
                            disabled={busyKey === 'announce' || !announcementText.trim()}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-400 px-3 py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-50 shrink-0"
                          >
                            <Send className="h-3.5 w-3.5" />
                            <span>Send</span>
                          </button>
                        </form>
                      )}

                      <div>
                        <div className="text-xs font-medium text-zinc-300 mb-1.5">
                          Recent Chat ({activeDetail?.messages.length ?? selectedRoom.chatMessageCount})
                        </div>
                        {!activeDetail || activeDetail.messages.length === 0 ? (
                          <p className="text-xs text-zinc-500 py-2">No chat messages yet.</p>
                        ) : (
                          <div className="max-h-48 overflow-y-auto divide-y divide-white/[0.05] border-t border-white/[0.06]">
                            {activeDetail.messages.map((msg) => (
                              <div
                                key={msg.id}
                                className="flex items-start justify-between gap-2 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="text-[11px] text-zinc-400">
                                    <span className="font-medium text-zinc-200">
                                      {msg.senderName}
                                    </span>{' '}
                                    · {formatTimestamp(msg.createdAt)}
                                  </div>
                                  <p className="text-zinc-200 break-words">
                                    {msg.sticker ? `[Sticker: ${msg.sticker.title}]` : msg.message}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  disabled={busyKey === `msg:${msg.id}`}
                                  onClick={() =>
                                    void handleDeleteMessage(selectedRoom.id, msg.id)
                                  }
                                  className="rounded border border-white/[0.1] hover:border-rose-500/40 px-2 py-0.5 text-[10px] text-zinc-400 hover:text-rose-300 shrink-0"
                                >
                                  Delete
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="border-t border-white/[0.06] pt-3">
                        <div className="text-xs font-medium text-zinc-300 mb-1.5">
                          Uploaded Media ({activeDetail?.mediaFiles.length ?? selectedRoom.uploadedFilesCount})
                        </div>
                        {!activeDetail || activeDetail.mediaFiles.length === 0 ? (
                          <p className="text-xs text-zinc-500">No uploaded MP3/MP4 files.</p>
                        ) : (
                          <div className="space-y-1.5 max-h-28 overflow-y-auto">
                            {activeDetail.mediaFiles.map((file) => (
                              <div
                                key={file.fileId}
                                className="flex items-center justify-between gap-2 text-[11px] text-zinc-300"
                              >
                                <span className="truncate">{file.originalName}</span>
                                <span className="font-mono text-zinc-500 shrink-0">
                                  {file.kind.toUpperCase()} · {formatBytes(file.sizeBytes)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    /* Admin Room Settings Controls */
                    <form
                      onSubmit={(e) => void handleSaveRoomSettings(e, selectedRoom.id)}
                      className="space-y-3 text-xs"
                    >
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="admin-edit-capacity"
                            className="block text-[11px] text-zinc-400 mb-1"
                          >
                            Max People
                          </label>
                          <input
                            id="admin-edit-capacity"
                            type="number"
                            min={2}
                            max={100}
                            value={editMaxParticipants}
                            onChange={(e) =>
                              setEditMaxParticipants(Math.max(2, Math.min(100, Number(e.target.value) || 2)))
                            }
                            className="w-full rounded-lg border border-white/[0.1] bg-obsidian-950 px-3 py-2 text-xs text-white focus:border-emerald-400/60 focus:outline-none"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="admin-edit-privacy"
                            className="block text-[11px] text-zinc-400 mb-1"
                          >
                            Privacy
                          </label>
                          <select
                            id="admin-edit-privacy"
                            value={editPrivacy}
                            onChange={(e) => setEditPrivacy(e.target.value as RoomPrivacy)}
                            className="w-full rounded-lg border border-white/[0.1] bg-obsidian-950 px-3 py-2 text-xs text-white focus:border-emerald-400/60 focus:outline-none"
                          >
                            <option value="PRIVATE">Private (Invite Code)</option>
                            <option value="UNLISTED">Unlisted (Direct Link)</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label
                          htmlFor="admin-edit-queuemode"
                          className="block text-[11px] text-zinc-400 mb-1"
                        >
                          Queue Mode
                        </label>
                        <select
                          id="admin-edit-queuemode"
                          value={editQueueMode}
                          onChange={(e) => setEditQueueMode(e.target.value as QueueMode)}
                          className="w-full rounded-lg border border-white/[0.1] bg-obsidian-950 px-3 py-2 text-xs text-white focus:border-emerald-400/60 focus:outline-none"
                        >
                          <option value="FCFS">First Come, First Served</option>
                          <option value="TAKE_TURNS">Take Turns</option>
                          <option value="VOTE_SKIP">Vote to Skip</option>
                          <option value="HOST_ONLY">Host Only</option>
                        </select>
                      </div>

                      <div className="space-y-2 pt-1">
                        <label className="flex items-center justify-between gap-2 text-zinc-300 cursor-pointer">
                          <span>Listeners can control playback</span>
                          <input
                            type="checkbox"
                            checked={editAllowControl}
                            onChange={(e) => setEditAllowControl(e.target.checked)}
                            className="accent-emerald-500"
                          />
                        </label>
                        <label className="flex items-center justify-between gap-2 text-zinc-300 cursor-pointer">
                          <span>Listeners can add tracks / upload</span>
                          <input
                            type="checkbox"
                            checked={editAllowQueue}
                            onChange={(e) => setEditAllowQueue(e.target.checked)}
                            className="accent-emerald-500"
                          />
                        </label>
                      </div>

                      <button
                        type="submit"
                        disabled={busyKey === 'settings' || selectedRoom.isClosed}
                        className="w-full rounded-lg bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-semibold text-zinc-950 transition disabled:opacity-50"
                      >
                        {busyKey === 'settings' ? 'Saving...' : 'Save Room Settings'}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Connected People & Hosts Directory */}
        {(activeTab === 'overview' || activeTab === 'users') && (
          <section className="rounded-xl border border-white/[0.08] bg-obsidian-900 overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/[0.08] px-4 py-3">
              <h2 className="text-sm font-semibold text-white">
                All Users & Hosts ({filteredUsers.length})
              </h2>
              <span className="text-xs text-zinc-400 tabular-nums">
                {filteredUsers.filter((u) => u.isConnected).length} connected ·{' '}
                {filteredUsers.filter((u) => u.isHost).length} hosts
              </span>
            </div>

            {filteredUsers.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">
                No users match the current filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/[0.06] text-[11px] font-medium text-zinc-400">
                      <th className="py-2.5 px-4">Name</th>
                      <th className="py-2.5 px-3">Role</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Active Rooms</th>
                      <th className="py-2.5 px-3 text-right">Tracks Added</th>
                      <th className="py-2.5 px-3 text-right">Messages</th>
                      <th className="py-2.5 px-4 text-right">Joined</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05] text-xs">
                    {filteredUsers.map((u) => (
                      <tr key={u.id} className="h-10 hover:bg-white/[0.03] transition">
                        <td className="py-2 px-4 font-medium text-white">{u.displayName}</td>
                        <td className="py-2 px-3 text-zinc-300">
                          {u.isHost ? `Host (${u.hostedRoomsCount})` : 'Listener'}
                        </td>
                        <td className="py-2 px-3">
                          <span
                            className={
                              u.isConnected ? 'text-emerald-400 font-medium' : 'text-zinc-500'
                            }
                          >
                            {u.isConnected ? 'Connected' : 'Offline'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-zinc-300 truncate max-w-[220px]">
                          {u.roomNames.length > 0 ? u.roomNames.join(', ') : 'None'}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-zinc-300">
                          {u.tracksAddedCount}
                        </td>
                        <td className="py-2 px-3 text-right font-mono tabular-nums text-zinc-300">
                          {u.chatMessagesCount}
                        </td>
                        <td className="py-2 px-4 text-right font-mono tabular-nums text-zinc-500 whitespace-nowrap">
                          {formatTimestamp(u.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
