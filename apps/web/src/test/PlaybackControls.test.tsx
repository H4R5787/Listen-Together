import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { PlaybackStateDTO, VoteSkipStateDTO } from '@listen-together/shared';
import { PlaybackControls } from '../components/room/PlaybackControls';

const samplePlayback: PlaybackStateDTO = {
  roomId: 'room-1',
  currentTrackId: 'track-1',
  currentTrack: {
    id: 'track-1',
    provider: 'YOUTUBE',
    providerTrackId: 'dQw4w9WgXcQ',
    title: 'Electric Horizon',
    artist: 'Neon Pulse',
    artworkUrl: null,
    durationMs: 210_000,
    isEmbeddable: true,
  },
  isPlaying: false,
  positionMs: 30_000,
  startedAtServerTime: 1_000_000,
  durationMs: 210_000,
  stateVersion: 2,
  updatedAt: 1_000_000,
  serverNow: 1_000_000,
};

const sampleVoteSkip: VoteSkipStateDTO = {
  trackId: 'track-1',
  stateVersion: 2,
  voterIds: ['user-1'],
  voteCount: 1,
  requiredVotes: 2,
  thresholdPercent: 60,
};

describe('PlaybackControls', () => {
  it('calls play, skip, and voteSkip callbacks when enabled', async () => {
    const user = userEvent.setup();
    const onPlay = vi.fn();
    const onPause = vi.fn();
    const onSeek = vi.fn();
    const onSkip = vi.fn();
    const onVoteSkip = vi.fn();

    render(
      <PlaybackControls
        playback={samplePlayback}
        voteSkip={sampleVoteSkip}
        currentUserId="user-2"
        canControl={true}
        canSkip={true}
        isVoteSkipMode={false}
        getEstimatedServerNow={() => 1_000_000}
        playerAdapter={null}
        onPlay={onPlay}
        onPause={onPause}
        onSeek={onSeek}
        onSkip={onSkip}
        onVoteSkip={onVoteSkip}
      />,
    );

    expect(screen.getByText('Electric Horizon')).toBeInTheDocument();
    expect(screen.getByText('Neon Pulse')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Play' }));
    expect(onPlay).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Skip track/i }));
    expect(onSkip).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /Vote Skip \(1\/2\)/i }));
    expect(onVoteSkip).toHaveBeenCalledTimes(1);
  });

  it('disables transport buttons when host-only playback control is active', () => {
    render(
      <PlaybackControls
        playback={{ ...samplePlayback, isPlaying: true }}
        voteSkip={sampleVoteSkip}
        currentUserId="user-2"
        canControl={false}
        canSkip={false}
        isVoteSkipMode={true}
        getEstimatedServerNow={() => 1_000_000}
        playerAdapter={null}
        onPlay={vi.fn()}
        onPause={vi.fn()}
        onSeek={vi.fn()}
        onSkip={vi.fn()}
        onPrevious={vi.fn()}
        onVoteSkip={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Replay' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Rewind 10 seconds/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Fast forward 10 seconds/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Skip track/i })).toBeDisabled();
    expect(screen.getByText(/Host-only playback controls enabled/i)).toBeInTheDocument();
  });

  it('hides vote skip and locks all controls for listeners in HOST_ONLY mode while keeping buttons visible', () => {
    render(
      <PlaybackControls
        playback={{ ...samplePlayback, isPlaying: true }}
        voteSkip={sampleVoteSkip}
        currentUserId="user-2"
        canControl={false}
        canSkip={false}
        canVoteSkip={false}
        isHostOnlyMode={true}
        isVoteSkipMode={false}
        getEstimatedServerNow={() => 1_000_000}
        playerAdapter={null}
        onPlay={vi.fn()}
        onPause={vi.fn()}
        onSeek={vi.fn()}
        onSkip={vi.fn()}
        onPrevious={vi.fn()}
        onVoteSkip={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Replay' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Rewind 10 seconds/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Fast forward 10 seconds/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Skip track/i })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Vote Skip/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Host-only mode is active/i)).toBeInTheDocument();
  });

  it('falls back to playerAdapter duration when track durationMs is missing or zero', () => {
    const adapterStub = {
      loadTrack: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
      seekTo: vi.fn(),
      getCurrentTimeSeconds: () => 0,
      getDurationSeconds: () => 180,
      getPlaybackRate: () => 1,
      setPlaybackRate: vi.fn(),
      setVolume: vi.fn(),
      mute: vi.fn(),
      unMute: vi.fn(),
      getStatus: () => 'PLAYING' as const,
      supportsFinePlaybackRate: false,
      destroy: vi.fn(),
    };

    render(
      <PlaybackControls
        playback={{
          ...samplePlayback,
          isPlaying: true,
          durationMs: null,
          currentTrack: { ...samplePlayback.currentTrack!, durationMs: 0 },
        }}
        voteSkip={sampleVoteSkip}
        currentUserId="user-2"
        canControl={true}
        canSkip={true}
        isVoteSkipMode={false}
        getEstimatedServerNow={() => 1_000_000}
        playerAdapter={adapterStub}
        onPlay={vi.fn()}
        onPause={vi.fn()}
        onSeek={vi.fn()}
        onSkip={vi.fn()}
        onVoteSkip={vi.fn()}
      />,
    );

    expect(screen.getByRole('slider', { name: /Seek playback position/i })).not.toBeDisabled();
    expect(screen.getByText('3:00')).toBeInTheDocument();
  });
});
