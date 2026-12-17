import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminDashboardDTO, AdminRoomDetailDTO } from '@listen-together/shared';
import { AdminPage } from '../pages/AdminPage';
import { useAdminStore } from '../stores/adminStore';
import { useAuthStore } from '../stores/authStore';

const mockGetAdminOverview = vi.fn();
const mockGetAdminRoomDetail = vi.fn();
const mockEnterAdminRoom = vi.fn();
const mockCloseAdminRoom = vi.fn();
const mockDeleteAdminRoom = vi.fn();
const mockRemoveAdminRoomParticipant = vi.fn();
const mockControlAdminRoomPlayback = vi.fn();
const mockAnnounceInAdminRoom = vi.fn();

vi.mock('../lib/api', () => ({
  api: {
    getAdminOverview: (...args: unknown[]) => mockGetAdminOverview(...args),
    getAdminRoomDetail: (...args: unknown[]) => mockGetAdminRoomDetail(...args),
    enterAdminRoom: (...args: unknown[]) => mockEnterAdminRoom(...args),
    closeAdminRoom: (...args: unknown[]) => mockCloseAdminRoom(...args),
    deleteAdminRoom: (...args: unknown[]) => mockDeleteAdminRoom(...args),
    removeAdminRoomParticipant: (...args: unknown[]) => mockRemoveAdminRoomParticipant(...args),
    controlAdminRoomPlayback: (...args: unknown[]) => mockControlAdminRoomPlayback(...args),
    announceInAdminRoom: (...args: unknown[]) => mockAnnounceInAdminRoom(...args),
  },
}));

const sampleDashboard: AdminDashboardDTO = {
  overview: {
    activeRooms: 1,
    closedRooms: 0,
    totalRooms: 1,
    playingRooms: 1,
    activeHosts: 1,
    connectedHosts: 1,
    connectedPeople: 3,
    totalParticipantsInActiveRooms: 3,
    liveSockets: 3,
    totalUsers: 3,
    tracksQueued: 2,
    tracksPlayed: 1,
    totalTracksHandled: 3,
    totalChatMessages: 14,
    uploadedMediaCount: 1,
    uploadedMediaBytes: 5_242_880,
    serverUptimeSeconds: 3665,
    memoryRssMb: 92,
    databaseMode: 'in-memory',
    generatedAt: '2026-12-16T15:00:00.000Z',
  },
  rooms: [
    {
      id: 'room-1',
      name: 'Sunset Lo-Fi',
      inviteCode: 'AB12CD34',
      privacy: 'PRIVATE',
      queueMode: 'FCFS',
      maxParticipants: 10,
      isClosed: false,
      createdAt: '2026-12-16T14:40:00.000Z',
      hostId: 'u-host',
      hostName: 'Rohan',
      hostConnected: true,
      connectedCount: 3,
      participantCount: 3,
      isPlaying: true,
      currentTrackTitle: 'Kalyani Chill Mix',
      currentTrackProvider: 'YOUTUBE',
      queuedCount: 2,
      playedCount: 1,
      chatMessageCount: 14,
      uploadedFilesCount: 1,
      uploadedBytes: 5_242_880,
      participants: [
        {
          id: 'p-1',
          userId: 'u-host',
          displayName: 'Rohan',
          role: 'HOST',
          isConnected: true,
          joinedAt: '2026-12-16T14:40:00.000Z',
          lastSeenAt: '2026-12-16T15:00:00.000Z',
        },
        {
          id: 'p-2',
          userId: 'u-2',
          displayName: 'Meera',
          role: 'PARTICIPANT',
          isConnected: true,
          joinedAt: '2026-12-16T14:42:00.000Z',
          lastSeenAt: '2026-12-16T15:00:00.000Z',
        },
        {
          id: 'p-3',
          userId: 'u-3',
          displayName: 'Kabir',
          role: 'PARTICIPANT',
          isConnected: true,
          joinedAt: '2026-12-16T14:45:00.000Z',
          lastSeenAt: '2026-12-16T15:00:00.000Z',
        },
      ],
    },
  ],
  users: [
    {
      id: 'u-host',
      displayName: 'Rohan',
      isGuest: true,
      isConnected: true,
      isHost: true,
      activeRoomsCount: 1,
      hostedRoomsCount: 1,
      roomNames: ['Sunset Lo-Fi'],
      tracksAddedCount: 2,
      chatMessagesCount: 6,
      createdAt: '2026-12-16T14:39:00.000Z',
    },
    {
      id: 'u-2',
      displayName: 'Meera',
      isGuest: true,
      isConnected: true,
      isHost: false,
      activeRoomsCount: 1,
      hostedRoomsCount: 0,
      roomNames: ['Sunset Lo-Fi'],
      tracksAddedCount: 1,
      chatMessagesCount: 5,
      createdAt: '2026-12-16T14:41:00.000Z',
    },
  ],
};

const sampleDetail: AdminRoomDetailDTO = {
  room: {
    id: 'room-1',
    name: 'Sunset Lo-Fi',
    ownerId: 'u-host',
    inviteCode: 'AB12CD34',
    privacy: 'PRIVATE',
    queueMode: 'FCFS',
    voteSkipThreshold: 60,
    maxParticipants: 10,
    allowParticipantControl: true,
    allowParticipantQueue: true,
    isClosed: false,
    createdAt: '2026-12-16T14:40:00.000Z',
  },
  hostName: 'Rohan',
  hostConnected: true,
  participants: sampleDashboard.rooms[0]!.participants,
  playback: {
    roomId: 'room-1',
    currentTrackId: 't-1',
    currentTrack: {
      id: 't-1',
      provider: 'YOUTUBE',
      providerTrackId: 'dQw4w9WgXcQ',
      title: 'Kalyani Chill Mix',
      artist: 'DJ',
      artworkUrl: null,
      durationMs: 200_000,
      isEmbeddable: true,
    },
    isPlaying: true,
    positionMs: 10_000,
    startedAtServerTime: 1000,
    durationMs: 200_000,
    stateVersion: 2,
    updatedAt: 1000,
    serverNow: 1000,
  },
  queue: [],
  playedTracks: [],
  messages: [
    {
      id: 'm-1',
      roomId: 'room-1',
      senderId: 'u-2',
      senderName: 'Meera',
      senderAvatarUrl: null,
      message: 'Love this vibe!',
      type: 'TEXT',
      createdAt: '2026-12-16T14:55:00.000Z',
    },
  ],
  mediaFiles: [],
};

describe('AdminPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAdminStore.getState().clearAdminToken();
    useAuthStore.getState().clearSession();
  });

  it('redirects unauthenticated visitors to /login instead of exposing admin access', () => {
    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/login" element={<div>Login Redirect Target</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText('Login Redirect Target')).toBeInTheDocument();
    expect(mockGetAdminOverview).not.toHaveBeenCalled();
  });

  it('allows admin to inspect rooms, remove a person, delete a room, and enter a room', async () => {
    useAdminStore
      .getState()
      .setAdminSession('admin-jwt-2', { username: 'admin', email: 'admin@example.com' });
    mockGetAdminOverview.mockResolvedValue(sampleDashboard);
    mockGetAdminRoomDetail.mockResolvedValue(sampleDetail);
    mockRemoveAdminRoomParticipant.mockResolvedValue({ removed: true });
    mockDeleteAdminRoom.mockResolvedValue({ deleted: true });
    mockEnterAdminRoom.mockResolvedValue({
      user: {
        id: 'admin-user-1',
        displayName: 'Admin (admin)',
        avatarUrl: null,
        isGuest: false,
        createdAt: '2026-12-16T15:00:00.000Z',
      },
      token: 'listener-jwt-for-admin',
      roomId: 'room-1',
    });

    render(
      <MemoryRouter initialEntries={['/admin']}>
        <Routes>
          <Route path="/admin" element={<AdminPage />} />
          <Route path="/room/:roomId" element={<div>Entered Live Room</div>} />
          <Route path="/login" element={<div>Login Page</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Application Overview')).toBeInTheDocument();
    expect(screen.getByText('admin@example.com')).toBeInTheDocument();
    expect(screen.getAllByText('Sunset Lo-Fi').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Meera').length).toBeGreaterThan(0);
    expect(screen.getByText('Kabir')).toBeInTheDocument();

    // Remove a participant from the room
    const removeButtons = screen.getAllByRole('button', { name: 'Remove' });
    fireEvent.click(removeButtons[1]!);
    await waitFor(() => {
      expect(mockRemoveAdminRoomParticipant).toHaveBeenCalledWith('room-1', 'u-2', 'admin-jwt-2');
    });

    // Permanently delete the room
    fireEvent.click(screen.getByRole('button', { name: /Delete Room/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => {
      expect(mockDeleteAdminRoom).toHaveBeenCalledWith('room-1', 'admin-jwt-2');
    });

    // Enter the active room directly as admin
    fireEvent.click(screen.getByRole('button', { name: /Enter Room/i }));
    await waitFor(() => {
      expect(mockEnterAdminRoom).toHaveBeenCalledWith('room-1', 'admin-jwt-2');
    });
    expect(await screen.findByText('Entered Live Room')).toBeInTheDocument();
  });
});
