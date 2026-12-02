import { describe, expect, it } from 'vitest';
import {
  canAddToQueue,
  canControlPlayback,
  canRemoveQueueItem,
  canReorderQueue,
  canSkipDirectly,
  canUpdateRoomSettings,
} from '../permissions.js';

describe('permissions', () => {
  const openFcfs = {
    queueMode: 'FCFS' as const,
    allowParticipantControl: true,
    allowParticipantQueue: true,
  };

  const lockedVoteSkip = {
    queueMode: 'VOTE_SKIP' as const,
    allowParticipantControl: false,
    allowParticipantQueue: false,
  };

  it('grants host full authority regardless of participant restrictions', () => {
    expect(canControlPlayback('HOST', lockedVoteSkip)).toBe(true);
    expect(canSkipDirectly('HOST', lockedVoteSkip)).toBe(true);
    expect(canAddToQueue('HOST', lockedVoteSkip)).toBe(true);
    expect(canRemoveQueueItem('HOST', 'host-1', 'other-2', lockedVoteSkip)).toBe(true);
    expect(canReorderQueue('HOST', lockedVoteSkip)).toBe(true);
    expect(canUpdateRoomSettings('HOST')).toBe(true);
  });

  it('enforces participant restrictions and VOTE_SKIP skip limits', () => {
    expect(canControlPlayback('PARTICIPANT', openFcfs)).toBe(true);
    expect(canSkipDirectly('PARTICIPANT', openFcfs)).toBe(true);
    expect(canSkipDirectly('PARTICIPANT', { ...openFcfs, queueMode: 'VOTE_SKIP' })).toBe(false);

    expect(canControlPlayback('PARTICIPANT', lockedVoteSkip)).toBe(false);
    expect(canAddToQueue('PARTICIPANT', lockedVoteSkip)).toBe(false);
    expect(canUpdateRoomSettings('PARTICIPANT')).toBe(false);

    // Participant can only remove their own items when queue editing is allowed
    expect(canRemoveQueueItem('PARTICIPANT', 'u1', 'u1', openFcfs)).toBe(true);
    expect(canRemoveQueueItem('PARTICIPANT', 'u1', 'u2', openFcfs)).toBe(false);
  });
});
