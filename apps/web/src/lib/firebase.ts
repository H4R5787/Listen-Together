import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import {
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Unsubscribe,
  type User,
} from 'firebase/auth';

const firebaseConfig = {
  apiKey: 'AIzaSyAipIy5qtZhmB5Xk00AU6EUmqAK0OLX5vM',
  authDomain: 'listen-together-c5bd6.firebaseapp.com',
  projectId: 'listen-together-c5bd6',
  storageBucket: 'listen-together-c5bd6.firebasestorage.app',
  messagingSenderId: '727867843266',
  appId: '1:727867843266:web:59d725bfc0cc9ed87ed15b',
  measurementId: 'G-1JHP3FRJR7',
};

export const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export let analytics: Analytics | null = null;
if (typeof window !== 'undefined') {
  void isSupported()
    .then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {
      // Analytics unsupported in headless/test environments
    });
}

export function getFirebaseErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}

export function isFirebaseInvalidCredentialError(err: unknown): boolean {
  const code = getFirebaseErrorCode(err);
  return (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found' ||
    code === 'auth/invalid-email' ||
    code === 'auth/missing-password'
  );
}

export function formatFirebaseSignUpError(err: unknown): string {
  const code = getFirebaseErrorCode(err);
  if (code === 'auth/email-already-in-use') {
    return 'User already exists. Please sign in';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not enabled in Firebase Authentication.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please try again later.';
  }
  return err instanceof Error ? err.message : 'Unable to create account.';
}

export function formatFirebaseSignInError(err: unknown): string {
  if (isFirebaseInvalidCredentialError(err)) {
    return 'Email or password is incorrect';
  }
  const code = getFirebaseErrorCode(err);
  if (code === 'auth/user-disabled') {
    return 'This account has been disabled.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please try again later.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not enabled in Firebase Authentication.';
  }
  return err instanceof Error ? err.message : 'Email or password is incorrect';
}

export function formatFirebaseGoogleError(err: unknown): string {
  const code = getFirebaseErrorCode(err);
  if (code === 'auth/popup-blocked') {
    return 'Pop-up was blocked by your browser. Please allow pop-ups and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google Sign-In is not enabled in Firebase Authentication.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not authorized for Google Sign-In in Firebase Console.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email using a different sign-in method.';
  }
  if (code === 'auth/web-storage-unsupported') {
    return 'Browser storage is blocked or unsupported. Please enable cookies/storage and try again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while connecting to Google. Please try again.';
  }
  return err instanceof Error ? err.message : 'Unable to sign in with Google.';
}

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export type FirebaseSignInResult =
  | { status: 'verified'; user: User }
  | { status: 'unverified'; email: string };

export type FirebaseGoogleSignInResult =
  | FirebaseSignInResult
  | { status: 'redirecting' }
  | null;

export async function signInWithFirebaseEmail(
  email: string,
  password: string,
): Promise<FirebaseSignInResult> {
  const cleanEmail = email.trim();
  const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
  if (typeof credential.user.reload === 'function') {
    await credential.user.reload();
  }
  if (!credential.user.emailVerified) {
    await sendEmailVerification(credential.user).catch(() => undefined);
    await signOut(auth);
    return {
      status: 'unverified',
      email: credential.user.email ?? cleanEmail,
    };
  }
  return {
    status: 'verified',
    user: credential.user,
  };
}

export async function signUpWithFirebaseEmail(
  email: string,
  password: string,
): Promise<{ email: string }> {
  const cleanEmail = email.trim();
  const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  try {
    await sendEmailVerification(credential.user);
  } finally {
    await signOut(auth);
  }
  return {
    email: credential.user.email ?? cleanEmail,
  };
}

async function normalizeVerifiedUserResult(user: User): Promise<FirebaseSignInResult> {
  if (!user.emailVerified && typeof user.reload === 'function') {
    await user.reload().catch(() => undefined);
  }
  if (!user.emailVerified) {
    await sendEmailVerification(user).catch(() => undefined);
    await signOut(auth);
    return {
      status: 'unverified',
      email: user.email ?? '',
    };
  }
  return {
    status: 'verified',
    user,
  };
}

export async function signInWithFirebaseGoogle(): Promise<FirebaseGoogleSignInResult> {
  try {
    const credential = await signInWithPopup(auth, googleProvider);
    return await normalizeVerifiedUserResult(credential.user);
  } catch (err) {
    const code = getFirebaseErrorCode(err);
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      return null;
    }
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, googleProvider);
      return { status: 'redirecting' };
    }
    throw err;
  }
}

export async function consumeFirebaseRedirectResult(): Promise<FirebaseSignInResult | null> {
  const credential = await getRedirectResult(auth);
  if (!credential?.user) {
    return null;
  }
  return normalizeVerifiedUserResult(credential.user);
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}

export function subscribeToFirebaseAuth(callback: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}
