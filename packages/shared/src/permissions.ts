import type { ParticipantRole, QueueMode } from './types.js';

export interface PermissionSettings {
  queueMode: QueueMode;
  allowParticipantControl: boolean;
  allowParticipantQueue: boolean;
}

export function isHostOnlyMode(settings: Pick<PermissionSettings, 'queueMode'>): boolean {
  return settings.queueMode === 'HOST_ONLY';
}

export function canControlPlayback(
  role: ParticipantRole,
  settings: PermissionSettings,
): boolean {
  if (role === 'HOST') return true;
  if (settings.queueMode === 'HOST_ONLY') return false;
  return settings.allowParticipantControl;
}

export function canSkipDirectly(role: ParticipantRole, settings: PermissionSettings): boolean {
  if (role === 'HOST') return true;
  if (settings.queueMode === 'HOST_ONLY' || settings.queueMode === 'VOTE_SKIP') return false;
  return settings.allowParticipantControl;
}

export function canVoteSkip(role: ParticipantRole, settings: PermissionSettings): boolean {
  if (role === 'HOST') return true;
  if (settings.queueMode === 'HOST_ONLY') return false;
  return true;
}

export function canAddToQueue(role: ParticipantRole, settings: PermissionSettings): boolean {
  if (role === 'HOST') return true;
  if (settings.queueMode === 'HOST_ONLY') return false;
  return settings.allowParticipantQueue;
}

export function canRemoveQueueItem(
  role: ParticipantRole,
  userId: string,
  itemAddedById: string,
  settings: PermissionSettings,
): boolean {
  if (role === 'HOST') return true;
  if (settings.queueMode === 'HOST_ONLY') return false;
  return settings.allowParticipantQueue && userId === itemAddedById;
}

export function canReorderQueue(role: ParticipantRole, settings: PermissionSettings): boolean {
  if (role === 'HOST') return true;
  if (settings.queueMode === 'HOST_ONLY') return false;
  return settings.allowParticipantQueue && settings.queueMode === 'FCFS';
}

export function canUpdateRoomSettings(role: ParticipantRole): boolean {
  return role === 'HOST';
}
