import { io, type Socket } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@listen-together/shared';

export type AppSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

const WS_URL = import.meta.env.VITE_WS_URL ?? '';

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
