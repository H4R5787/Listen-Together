import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@listen-together/shared';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function resolveWsUrl(raw: string | undefined): string {
  const value = (raw ?? '').trim();
  if (!value) return '';
  if (value.includes('localhost:4000') || value.includes('127.0.0.1:4000')) {
    return '';
  }
  if (
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1' &&
    (value.includes('localhost') || value.includes('127.0.0.1'))
  ) {
    return '';
  }
  return value;
}

const WS_URL = resolveWsUrl(import.meta.env.VITE_WS_URL);

let socketInstance: AppSocket | null = null;

export function getOrCreateSocket(token: string): AppSocket {
  if (socketInstance) {
    socketInstance.auth = { token };
    return socketInstance;
  }

  socketInstance = io(WS_URL || undefined, {
    auth: { token },
    withCredentials: true,
    autoConnect: false,
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5000,
  });

  return socketInstance;
}

export function disconnectSocket(): void {
  if (socketInstance) {
    socketInstance.disconnect();
    socketInstance = null;
  }
}
