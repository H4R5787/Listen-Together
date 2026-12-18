import jwt, { type JwtPayload } from 'jsonwebtoken';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';

const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const CERT_FETCH_TIMEOUT_MS = 8_000;

interface CachedCerts {
  certs: Record<string, string>;
  expiresAt: number;
}

let certCache: CachedCerts | null = null;

export function clearFirebaseCertCache(): void {
  certCache = null;
}

function parseMaxAgeMs(cacheControlHeader: string | null): number {
  if (!cacheControlHeader) return 60 * 60 * 1000;
  const match = /max-age=(\d+)/i.exec(cacheControlHeader);
  if (!match) return 60 * 60 * 1000;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return 60 * 60 * 1000;
  return Math.min(seconds, 24 * 60 * 60) * 1000;
}

async function fetchFirebaseCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && certCache && certCache.expiresAt > now) {
    return certCache.certs;
  }

  let response: Response;
  try {
    response = await fetch(FIREBASE_CERTS_URL, {
      signal: AbortSignal.timeout(CERT_FETCH_TIMEOUT_MS),
    });
  } catch {
    throw new AppError(503, 'INTERNAL_ERROR', 'Unable to verify Firebase account session right now.');
  }

  if (!response.ok) {
    throw new AppError(503, 'INTERNAL_ERROR', 'Unable to verify Firebase account session right now.');
  }

  const certs = (await response.json()) as Record<string, string>;
  if (!certs || typeof certs !== 'object') {
    throw new AppError(503, 'INTERNAL_ERROR', 'Invalid Firebase certificate response.');
  }

  certCache = {
    certs,
    expiresAt: now + parseMaxAgeMs(response.headers.get('cache-control')),
  };
  return certs;
}

export interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  name: string | null;
  picture: string | null;
}

export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseUser> {
  const decoded = jwt.decode(idToken, { complete: true });
  if (!decoded || typeof decoded !== 'object' || !decoded.header) {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid Firebase ID token');
  }

  const { kid, alg } = decoded.header;
  if (alg !== 'RS256' || typeof kid !== 'string' || !kid) {
    throw new AppError(401, 'UNAUTHORIZED', 'Unsupported Firebase ID token header');
  }

  let certs = await fetchFirebaseCerts(false);
  let certPem = certs[kid];
  if (!certPem) {
    certs = await fetchFirebaseCerts(true);
    certPem = certs[kid];
  }

  if (!certPem) {
    throw new AppError(401, 'UNAUTHORIZED', 'Unrecognized Firebase signing key');
  }

  const projectId = env.FIREBASE_PROJECT_ID;
  let payload: JwtPayload;
  try {
    const verified = jwt.verify(idToken, certPem, {
      algorithms: ['RS256'],
      audience: projectId,
      issuer: `https://securetoken.google.com/${projectId}`,
      clockTolerance: 60,
    });
    if (typeof verified !== 'object' || verified === null) {
      throw new Error('Invalid payload');
    }
    payload = verified as JwtPayload;
  } catch {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired Firebase ID token');
  }

  const uid = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const email = typeof payload.email === 'string' ? payload.email.trim() : '';
  const emailVerified = payload.email_verified === true;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : 0;
  const nowSeconds = Math.floor(Date.now() / 1000);

  if (!uid || uid.length > 128 || !email || authTime > nowSeconds + 300) {
    throw new AppError(401, 'UNAUTHORIZED', 'Firebase account token claims are incomplete');
  }

  if (!emailVerified) {
    throw new AppError(403, 'FORBIDDEN', 'Please verify your email before accessing account features.');
  }

  const name = typeof payload.name === 'string' && payload.name.trim() ? payload.name.trim() : null;
  const picture =
    typeof payload.picture === 'string' && /^https?:\/\//i.test(payload.picture.trim())
      ? payload.picture.trim().slice(0, 500)
      : null;

  return {
    uid,
    email,
    name,
    picture,
  };
}
