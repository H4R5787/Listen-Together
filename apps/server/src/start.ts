import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');
const schemaPath = path.resolve(serverRoot, 'prisma', 'schema.prisma');

const databaseUrl = process.env.DATABASE_URL?.trim();

if (databaseUrl && existsSync(schemaPath)) {
  const binName = process.platform === 'win32' ? 'prisma.cmd' : 'prisma';
  const localPrismaBin = path.resolve(serverRoot, 'node_modules', '.bin', binName);
  const rootPrismaBin = path.resolve(serverRoot, '..', '..', 'node_modules', '.bin', binName);
  const prismaBin = existsSync(localPrismaBin)
    ? localPrismaBin
    : existsSync(rootPrismaBin)
      ? rootPrismaBin
      : 'prisma';

  try {
    console.info('[Listen Together] Running Prisma database migrations...');
    execFileSync(prismaBin, ['migrate', 'deploy', '--schema', schemaPath], {
      stdio: 'inherit',
      env: process.env,
    });
  } catch (err) {
    console.warn(
      '[Listen Together] Prisma migrate deploy could not complete; starting server:',
      err instanceof Error ? err.message : String(err),
    );
  }
}

await import('./index.js');
