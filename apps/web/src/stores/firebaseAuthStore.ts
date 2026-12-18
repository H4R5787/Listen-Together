import { create } from 'zustand';
import type { User } from 'firebase/auth';
import { api } from '../lib/api';
import {
  auth,
  consumeFirebaseRedirectResult,
  formatFirebaseGoogleError,
  signOutFirebase,
  subscribeToFirebaseAuth,
} from '../lib/firebase';
import { useAuthStore } from './authStore';

export interface FirebaseAuthUser {
  uid: string;
  email: string | null;
}

export type BackendSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

interface FirebaseAuthState {
  firebaseUser: FirebaseAuthUser | null;
  authInitialized: boolean;
  backendSyncStatus: BackendSyncStatus;
  backendSyncError: string | null;
  redirectVerificationEmail: string | null;
  setFirebaseUser: (user: FirebaseAuthUser | null) => void;
  clearAuthError: () => void;
  clearRedirectVerificationEmail: () => void;
  logoutFirebaseUser: () => Promise<void>;
}

let syncedFirebaseUid: string | null = null;
let backendSessionVerified = false;
let inFlightSync: Promise<boolean> | null = null;
let inFlightSyncUid: string | null = null;

export async function syncBackendAccountSession(
  user: Pick<User, 'uid' | 'email' | 'emailVerified'> & { getIdToken?: () => Promise<string> },
): Promise<boolean> {
  if (!user.emailVerified || typeof user.getIdToken !== 'function') {
    return false;
  }
  if (typeof api?.exchangeFirebaseSession !== 'function') {
    return false;
  }
  if (inFlightSync && inFlightSyncUid === user.uid) {
    return inFlightSync;
  }

  useFirebaseAuthStore.setState({
    backendSyncStatus: 'syncing',
    backendSyncError: null,
  });

  inFlightSyncUid = user.uid;
  inFlightSync = (async () => {
    try {
      const idToken = await user.getIdToken!();
      const res = await api.exchangeFirebaseSession(idToken);
      useAuthStore.getState().setSession(res.user, res.token);
      syncedFirebaseUid = user.uid;
      backendSessionVerified = true;
      useFirebaseAuthStore.setState({
        backendSyncStatus: 'synced',
        backendSyncError: null,
      });
      return true;
    } catch (err) {
      backendSessionVerified = false;
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : 'Could not finish syncing your account session. Please try again.';
      useFirebaseAuthStore.setState({
        backendSyncStatus: 'error',
        backendSyncError: message,
      });
      return false;
    } finally {
      inFlightSync = null;
      inFlightSyncUid = null;
    }
  })();

  return inFlightSync;
}

export async function ensureRegisteredBackendSession(forceRefresh = false): Promise<boolean> {
  const current = auth?.currentUser;

  if (forceRefresh) {
    backendSessionVerified = false;
    if (current && current.emailVerified) {
      return syncBackendAccountSession(current);
    }
    return false;
  }

  const { user, token } = useAuthStore.getState();
  if (user && !user.isGuest && token) {
    if (current && current.emailVerified) {
      if (backendSessionVerified && syncedFirebaseUid === current.uid) {
        return true;
      }
      return syncBackendAccountSession(current);
    }
    return true;
  }

  if (current && current.emailVerified) {
    return syncBackendAccountSession(current);
  }
  return false;
}

export const useFirebaseAuthStore = create<FirebaseAuthState>((set) => ({
  firebaseUser: null,
  authInitialized: false,
  backendSyncStatus: 'idle',
  backendSyncError: null,
  redirectVerificationEmail: null,
  setFirebaseUser: (firebaseUser) => {
    if (!firebaseUser) {
      syncedFirebaseUid = null;
      backendSessionVerified = false;
      set({
        firebaseUser: null,
        authInitialized: true,
        backendSyncStatus: 'idle',
        backendSyncError: null,
      });
      return;
    }

    const authState = useAuthStore.getState();
    const hasRegisteredSession =
      Boolean(authState.token) && Boolean(authState.user && !authState.user.isGuest);

    set({
      firebaseUser,
      authInitialized: true,
      backendSyncStatus:
        (syncedFirebaseUid === firebaseUser.uid && backendSessionVerified) || hasRegisteredSession
          ? 'synced'
          : 'idle',
      backendSyncError: null,
    });
  },
  clearAuthError: () => set({ backendSyncError: null, backendSyncStatus: 'idle' }),
  clearRedirectVerificationEmail: () => set({ redirectVerificationEmail: null }),
  logoutFirebaseUser: async () => {
    syncedFirebaseUid = null;
    backendSessionVerified = false;
    await signOutFirebase();
    const authState = useAuthStore.getState();
    if (authState.user || authState.token) {
      authState.clearSession();
      if (typeof api?.logoutAccountSession === 'function') {
        await api.logoutAccountSession().catch(() => undefined);
      }
    }
    set({
      firebaseUser: null,
      authInitialized: true,
      backendSyncStatus: 'idle',
      backendSyncError: null,
      redirectVerificationEmail: null,
    });
  },
}));

let initialAuthCallbackReceived = false;
let redirectCheckCompleted = typeof consumeFirebaseRedirectResult !== 'function';

function finalizeInitIfReady() {
  if (initialAuthCallbackReceived && redirectCheckCompleted) {
    useFirebaseAuthStore.setState({ authInitialized: true });
  }
}

if (typeof consumeFirebaseRedirectResult === 'function') {
  void consumeFirebaseRedirectResult()
    .then(async (result) => {
      if (result?.status === 'unverified') {
        syncedFirebaseUid = null;
        backendSessionVerified = false;
        useFirebaseAuthStore.setState({
          firebaseUser: null,
          backendSyncStatus: 'idle',
          backendSyncError: null,
          redirectVerificationEmail: result.email,
        });
      } else if (result?.status === 'verified') {
        useFirebaseAuthStore.setState({
          firebaseUser: { uid: result.user.uid, email: result.user.email },
          backendSyncStatus: 'syncing',
          backendSyncError: null,
          redirectVerificationEmail: null,
        });
        await syncBackendAccountSession(result.user);
      }
    })
    .catch((err) => {
      useFirebaseAuthStore.setState({
        backendSyncStatus: 'error',
        backendSyncError:
          typeof formatFirebaseGoogleError === 'function'
            ? formatFirebaseGoogleError(err)
            : 'Unable to sign in with Google.',
      });
    })
    .finally(() => {
      redirectCheckCompleted = true;
      finalizeInitIfReady();
    });
}

subscribeToFirebaseAuth((user) => {
  initialAuthCallbackReceived = true;
  if (user && user.emailVerified) {
    const alreadySynced = syncedFirebaseUid === user.uid && backendSessionVerified;
    useFirebaseAuthStore.setState((prev) => ({
      firebaseUser: { uid: user.uid, email: user.email },
      authInitialized: redirectCheckCompleted ? true : prev.authInitialized,
      backendSyncStatus: alreadySynced ? 'synced' : 'syncing',
      backendSyncError: null,
    }));
    if (!alreadySynced) {
      void syncBackendAccountSession(user);
    }
  } else {
    syncedFirebaseUid = null;
    backendSessionVerified = false;
    const authState = useAuthStore.getState();
    if (authState.user && !authState.user.isGuest) {
      authState.clearSession();
    }
    useFirebaseAuthStore.setState((prev) => ({
      firebaseUser: null,
      authInitialized: redirectCheckCompleted ? true : prev.authInitialized,
      backendSyncStatus: prev.backendSyncStatus === 'error' ? 'error' : 'idle',
    }));
  }
});
