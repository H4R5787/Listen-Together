import path from 'node:path';

export interface StoragePaths {
  baseDir: string;
  dataDir: string;
  uploadDir: string;
  playlistsFile: string;
  accountMediaFile: string;
}

export function normalizeOptionalEnvString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function resolvePublicAppUrl(options: {
  publicAppUrl?: string;
  railwayPublicDomain?: string;
}): string {
  const explicit = normalizeOptionalEnvString(options.publicAppUrl);
  if (explicit) {
    return explicit.replace(/\/+$/, '');
  }

  const railwayDomain = normalizeOptionalEnvString(options.railwayPublicDomain);
  if (railwayDomain) {
    const cleanDomain = railwayDomain.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    return `https://${cleanDomain}`;
  }

  return 'http://localhost:3000';
}

export function resolveCookieSecure(options: {
  cookieSecure?: string;
  publicAppUrl: string;
  railwayPublicDomain?: string;
}): boolean {
  const raw = normalizeOptionalEnvString(options.cookieSecure)?.toLowerCase();
  if (raw === 'true') return true;
  if (raw === 'false') return false;

  if (normalizeOptionalEnvString(options.railwayPublicDomain)) {
    return true;
  }

  return options.publicAppUrl.toLowerCase().startsWith('https://');
}

function withTrailingSep(dir: string): string {
  return dir.endsWith(path.sep) ? dir : `${dir}${path.sep}`;
}

export function resolveStoragePaths(options: {
  dataDir?: string;
  railwayVolumeMountPath?: string;
  cwd?: string;
}): StoragePaths {
  const rawBase =
    normalizeOptionalEnvString(options.dataDir) ??
    normalizeOptionalEnvString(options.railwayVolumeMountPath) ??
    normalizeOptionalEnvString(options.cwd) ??
    process.cwd();

  const baseDir = path.resolve(rawBase);
  const dataDir = path.resolve(baseDir, '.data');
  const uploadDir = path.resolve(baseDir, 'uploads');
  const playlistsFile = path.resolve(dataDir, 'playlists.json');
  const accountMediaFile = path.resolve(dataDir, 'account-media.json');

  const basePrefix = withTrailingSep(baseDir);
  const dataPrefix = withTrailingSep(dataDir);

  if (!dataDir.startsWith(basePrefix) || !uploadDir.startsWith(basePrefix)) {
    throw new Error('Invalid storage directory configuration');
  }
  if (!playlistsFile.startsWith(dataPrefix) || !accountMediaFile.startsWith(dataPrefix)) {
    throw new Error('Invalid metadata storage file configuration');
  }

  return {
    baseDir,
    dataDir,
    uploadDir,
    playlistsFile,
    accountMediaFile,
  };
}
