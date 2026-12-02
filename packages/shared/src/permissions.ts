import type { ParticipantRole, QueueMode } from './types.js';

export interface PermissionSettings {
  queueMode: QueueMode;
  allowParticipantControl: boolean;
  allowParticipantQueue: boolean;
}

export function canControlPlayback(
  role: ParticipantRole,
  settings: PermissionSettings,
): boolean {
  if (role === 'HOST') return true;
  return settings.allowParticipantControl;
}

export function canSkipDirectly(role: ParticipantRole, settings: PermissionSettings): boolean {
  if (role === 'HOST') return true;
  if (settings.queueMode === 'VOTE_SKIP') return false;
  return settings.allowParticipantControl;
}

export function canAddToQueue(role: ParticipantRole, settings: PermissionSettings): boolean {
  if (role === 'HOST') return true;
  return settings.allowParticipantQueue;
}

export function canRemoveQueueItem(
  role: ParticipantRole,
  userId: string,
  itemAddedById: string,
  settings: PermissionSettings,
): boolean {
  if (role === 'HOST') return true;
  return settings.allowParticipantQueue && userId === itemAddedById;
}

export function canReorderQueue(role: ParticipantRole, settings: PermissionSettings): boolean {
  if (role === 'HOST') return true;
  return settings.allowParticipantQueue && settings.queueMode === 'FCFS';
}

export function canUpdateRoomSettings(role: ParticipantRole): boolean {
  return role === 'HOST';
}
