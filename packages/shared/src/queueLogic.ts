import type { QueueItemDTO, QueueMode, VoteSkipStateDTO } from './types.js';

/**
 * Re-orders queue items deterministically according to the active QueueMode.
 * - FCFS / VOTE_SKIP: preserves submission/position order.
 * - TAKE_TURNS: interleaves one track per contributor per round, starting after `lastTurnUserId`.
 */
export function orderQueueItems(
  items: QueueItemDTO[],
  mode: QueueMode,
  lastTurnUserId: string | null = null,
): QueueItemDTO[] {
  if (items.length <= 1) {
    return items.map((item, idx) => ({ ...item, position: idx }));
  }

  const baseSorted = [...items].sort((a, b) => {
    if (a.position !== b.position) return a.position - b.position;
    return a.createdAt.localeCompare(b.createdAt);
  });

  if (mode !== 'TAKE_TURNS') {
    return baseSorted.map((item, idx) => ({ ...item, position: idx }));
  }

  // Group items per contributor while preserving each contributor's FIFO order.
  const userQueues = new Map<string, QueueItemDTO[]>();
  const userOrder: string[] = [];

  for (const item of baseSorted) {
    let list = userQueues.get(item.addedById);
    if (!list) {
      list = [];
      userQueues.set(item.addedById, list);
      userOrder.push(item.addedById);
    }
    list.push(item);
  }

  // Rotate contributor order so the person who just had a turn goes to the back.
  if (lastTurnUserId) {
    const idx = userOrder.indexOf(lastTurnUserId);
    if (idx !== -1 && userOrder.length > 1) {
      const rotated = [...userOrder.slice(idx + 1), ...userOrder.slice(0, idx + 1)];
      userOrder.splice(0, userOrder.length, ...rotated);
    }
  }

  const result: QueueItemDTO[] = [];
  let remaining = baseSorted.length;

  while (remaining > 0) {
    for (const userId of userOrder) {
      const list = userQueues.get(userId);
      if (list && list.length > 0) {
        const next = list.shift()!;
        result.push({ ...next, position: result.length });
        remaining -= 1;
      }
    }
  }

  return result;
}

export function computeVoteSkipState(params: {
  trackId: string | null;
  stateVersion: number;
  voterIds: string[];
  activeParticipantCount: number;
  thresholdPercent: number;
}): { voteSkip: VoteSkipStateDTO; thresholdReached: boolean } {
  const uniqueVoters = Array.from(new Set(params.voterIds));
  const activeCount = Math.max(1, params.activeParticipantCount);
  const clampedThreshold = Math.min(100, Math.max(10, params.thresholdPercent));
  const requiredVotes = Math.max(1, Math.ceil((activeCount * clampedThreshold) / 100));
  const voteCount = params.trackId ? uniqueVoters.length : 0;

  return {
    voteSkip: {
      trackId: params.trackId,
      stateVersion: params.stateVersion,
      voterIds: params.trackId ? uniqueVoters : [],
      voteCount,
      requiredVotes,
      thresholdPercent: clampedThreshold,
    },
    thresholdReached: Boolean(params.trackId) && voteCount >= requiredVotes,
  };
}
