import { resolveStoragePaths } from './deployment.js';
import { env } from './env.js';

export const storagePaths = resolveStoragePaths({
  dataDir: env.DATA_DIR,
  railwayVolumeMountPath: env.RAILWAY_VOLUME_MOUNT_PATH,
  cwd: process.cwd(),
});
