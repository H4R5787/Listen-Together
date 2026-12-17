import { existsSync } from 'node:fs';
import { createConnection } from 'node:net';

/**
 * Lightweight pre-flight socket probe so optional backing services (PostgreSQL / Redis)
 * can fall back silently to in-memory stores when no service is running locally.
 */
export function probeUrlTcp(rawUrl: string, defaultPort: number, timeoutMs = 450): Promise<boolean> {
  let host: string;
  let port: number;
  let unixSocketPath: string | null = null;

  try {
    const parsed = new URL(rawUrl);
    const socketParam = parsed.searchParams.get('host');
    if (socketParam && socketParam.startsWith('/')) {
      unixSocketPath = socketParam;
    }
    host = parsed.hostname;
    port = parsed.port ? Number(parsed.port) : defaultPort;
  } catch {
    return Promise.resolve(false);
  }

  if (unixSocketPath) {
    return Promise.resolve(existsSync(unixSocketPath));
  }

  if (!host || !Number.isInteger(port) || port <= 0) {
    return Promise.resolve(false);
  }

  return new Promise((resolve) => {
    let settled = false;
    const socket = createConnection({ host, port });

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };

    socket.setTimeout(timeoutMs);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
  });
}
