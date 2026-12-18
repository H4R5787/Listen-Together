import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveStoragePaths } from './deployment.js';
import { env } from './env.js';

function resolveDefaultBaseDir(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const workspaceRoot = path.resolve(currentDir, '../../../..');
  if (existsSync(path.join(workspaceRoot, 'package.json'))) {
    return workspaceRoot;
  }
  return process.cwd();
}

export const storagePaths = resolveStoragePaths({
  dataDir: env.DATA_DIR,
  railwayVolumeMountPath: env.RAILWAY_VOLUME_MOUNT_PATH,
  cwd: resolveDefaultBaseDir(),
});
