import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  normalizeOptionalEnvString,
  resolveCookieSecure,
  resolvePublicAppUrl,
  resolveStoragePaths,
} from '../config/deployment.js';

describe('Railway & deployment config helpers', () => {
  it('treats blank environment strings as undefined', () => {
    expect(normalizeOptionalEnvString(undefined)).toBeUndefined();
    expect(normalizeOptionalEnvString('')).toBeUndefined();
    expect(normalizeOptionalEnvString('   ')).toBeUndefined();
    expect(normalizeOptionalEnvString('  value  ')).toBe('value');
  });

  it('derives PUBLIC_APP_URL from RAILWAY_PUBLIC_DOMAIN when unset', () => {
    expect(resolvePublicAppUrl({})).toBe('http://localhost:3000');
    expect(resolvePublicAppUrl({ railwayPublicDomain: 'listen-prod.up.railway.app' })).toBe(
      'https://listen-prod.up.railway.app',
    );
    expect(
      resolvePublicAppUrl({
        publicAppUrl: 'https://music.example.com/',
        railwayPublicDomain: 'listen-prod.up.railway.app',
      }),
    ).toBe('https://music.example.com');
  });

  it('auto-enables secure cookies for Railway HTTPS domains unless explicitly disabled', () => {
    expect(
      resolveCookieSecure({
        publicAppUrl: 'http://localhost:3000',
      }),
    ).toBe(false);

    expect(
      resolveCookieSecure({
        publicAppUrl: 'https://listen-prod.up.railway.app',
        railwayPublicDomain: 'listen-prod.up.railway.app',
      }),
    ).toBe(true);

    expect(
      resolveCookieSecure({
        cookieSecure: 'false',
        publicAppUrl: 'https://listen-prod.up.railway.app',
        railwayPublicDomain: 'listen-prod.up.railway.app',
      }),
    ).toBe(false);

    expect(
      resolveCookieSecure({
        cookieSecure: 'true',
        publicAppUrl: 'http://localhost:3000',
      }),
    ).toBe(true);
  });

  it('prefers DATA_DIR, then RAILWAY_VOLUME_MOUNT_PATH, then cwd for storage paths', () => {
    const fromVolume = resolveStoragePaths({
      railwayVolumeMountPath: '/data',
      cwd: '/app',
    });
    expect(fromVolume.baseDir).toBe(path.resolve('/data'));
    expect(fromVolume.uploadDir).toBe(path.resolve('/data', 'uploads'));
    expect(fromVolume.dataDir).toBe(path.resolve('/data', '.data'));
    expect(fromVolume.playlistsFile).toBe(path.resolve('/data', '.data', 'playlists.json'));
    expect(fromVolume.accountMediaFile).toBe(path.resolve('/data', '.data', 'account-media.json'));

    const fromDataDir = resolveStoragePaths({
      dataDir: '/custom-storage',
      railwayVolumeMountPath: '/data',
      cwd: '/app',
    });
    expect(fromDataDir.baseDir).toBe(path.resolve('/custom-storage'));

    const fromCwd = resolveStoragePaths({ cwd: '/app' });
    expect(fromCwd.baseDir).toBe(path.resolve('/app'));
  });
});
