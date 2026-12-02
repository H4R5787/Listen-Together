import { describe, expect, it } from 'vitest';
import { computeVoteSkipState, orderQueueItems } from '../queueLogic.js';
import type { QueueItemDTO } from '../types.js';

function makeItem(id: string, addedById: string, position: number): QueueItemDTO {
  return {
    id,
    roomId: 'room-1',
    addedById,
    addedByName: addedById,
    position,
    createdAt: `2026-01-01T00:00:0${position}.000Z`,
    track: {
      id: `track-${id}`,
      provider: 'YOUTUBE',
      providerTrackId: 'dQw4w9WgXcQ',
      title: `Track ${id}`,
      artist: 'Artist',
      artworkUrl: null,
      durationMs: 180_000,
      isEmbeddable: true,
    },
  };
}

describe('queueLogic', () => {
  it('preserves FIFO order in FCFS mode', () => {
    const items = [makeItem('1', 'alice', 0), makeItem('2', 'alice', 1), makeItem('3', 'bob', 2)];
    const ordered = orderQueueItems(items, 'FCFS');
    expect(ordered.map((i) => i.id)).toEqual(['1', '2', '3']);
  });

  it('interleaves contributors fairly in TAKE_TURNS mode', () => {
    const items = [
      makeItem('a1', 'alice', 0),
      makeItem('a2', 'alice', 1),
      makeItem('a3', 'alice', 2),
      makeItem('b1', 'bob', 3),
      makeItem('b2', 'bob', 4),
      makeItem('c1', 'carol', 5),
    ];

    // Without lastTurnUserId: round 1 -> a1, b1, c1; round 2 -> a2, b2; round 3 -> a3
    const ordered = orderQueueItems(items, 'TAKE_TURNS', null);
    expect(ordered.map((i) => i.id)).toEqual(['a1', 'b1', 'c1', 'a2', 'b2', 'a3']);

    // When alice just had her turn, bob goes first!
    const rotated = orderQueueItems(items, 'TAKE_TURNS', 'alice');
    expect(rotated.map((i) => i.id)).toEqual(['b1', 'c1', 'a1', 'b2', 'a2', 'a3']);
  });

  it('computes vote-to-skip thresholds accurately', () => {
    // 2 listeners at 60% threshold -> ceil(1.2) = 2 votes required
    const oneVote = computeVoteSkipState({
      trackId: 't1',
      stateVersion: 2,
      voterIds: ['alice'],
      activeParticipantCount: 2,
      thresholdPercent: 60,
    });
    expect(oneVote.voteSkip.requiredVotes).toBe(2);
    expect(oneVote.thresholdReached).toBe(false);

    const twoVotes = computeVoteSkipState({
      trackId: 't1',
      stateVersion: 2,
      voterIds: ['alice', 'bob', 'alice'], // duplicate voter deduplicated
      activeParticipantCount: 2,
      thresholdPercent: 60,
    });
    expect(twoVotes.voteSkip.voteCount).toBe(2);
    expect(twoVotes.thresholdReached).toBe(true);
  });
});
