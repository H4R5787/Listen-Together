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

export async function syncBackendAccountSession(
  user: Pick<User, 'uid' | 'email' | 'emailVerified'> & { getIdToken?: () => Promise<string> },
): Promise<boolean> {
  if (!user.emailVerified || typeof user.getIdToken !== 'function') {
    return false;
  }
  if (typeof api?.exchangeFirebaseSession !== 'function') {
    return false;
  }
  try {
    const idToken = await user.getIdToken();
    const res = await api.exchangeFirebaseSession(idToken);
    useAuthStore.getState().setSession(res.user, res.token);
    return true;
  } catch {
    return false;
  }
}

export async function ensureRegisteredBackendSession(): Promise<boolean> {
  const { user, token } = useAuthStore.getState();
  if (user && !user.isGuest && token) {
    return true;
  }
  const current = auth?.currentUser;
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
    useFirebaseAuthStore.getState().setFirebaseUser(null);
  }
});
