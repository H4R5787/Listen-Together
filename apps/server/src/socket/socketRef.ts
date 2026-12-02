import type { Server } from 'socket.io';
import type { ClientToServerEvents, ServerToClientEvents } from '@listen-together/shared';

export type TypedSocketServer = Server<ClientToServerEvents, ServerToClientEvents>;

let ioInstance: TypedSocketServer | null = null;

export function setIO(io: TypedSocketServer): void {
  ioInstance = io;
}

export function getIO(): TypedSocketServer | null {
  return ioInstance;
}
