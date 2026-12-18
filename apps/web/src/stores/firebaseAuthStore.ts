import { create } from 'zustand';
import type { User } from 'firebase/auth';
import { api } from '../lib/api';
import { auth, signOutFirebase, subscribeToFirebaseAuth } from '../lib/firebase';
import { useAuthStore } from './authStore';

export interface FirebaseAuthUser {
  uid: string;
  email: string | null;
}

interface FirebaseAuthState {
  firebaseUser: FirebaseAuthUser | null;
  authInitialized: boolean;
  setFirebaseUser: (user: FirebaseAuthUser | null) => void;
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

  inFlightSyncUid = user.uid;
  inFlightSync = (async () => {
    try {
      const idToken = await user.getIdToken!();
      const res = await api.exchangeFirebaseSession(idToken);
      useAuthStore.getState().setSession(res.user, res.token);
      syncedFirebaseUid = user.uid;
      backendSessionVerified = true;
      return true;
    } catch {
      backendSessionVerified = false;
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
  setFirebaseUser: (firebaseUser) => set({ firebaseUser, authInitialized: true }),
  logoutFirebaseUser: async () => {
    syncedFirebaseUid = null;
    backendSessionVerified = false;
    await signOutFirebase();
    const authState = useAuthStore.getState();
    if (authState.user && !authState.user.isGuest) {
      authState.clearSession();
      if (typeof api?.logoutAccountSession === 'function') {
        await api.logoutAccountSession().catch(() => undefined);
      }
    }
    set({ firebaseUser: null, authInitialized: true });
  },
}));

subscribeToFirebaseAuth((user) => {
  if (user && user.emailVerified) {
    useFirebaseAuthStore.getState().setFirebaseUser({ uid: user.uid, email: user.email });
    void syncBackendAccountSession(user);
  } else {
    syncedFirebaseUid = null;
    backendSessionVerified = false;
    const authState = useAuthStore.getState();
    if (authState.user && !authState.user.isGuest) {
      authState.clearSession();
    }
    useFirebaseAuthStore.getState().setFirebaseUser(null);
  }
});
