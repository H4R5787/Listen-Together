import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { UserDTO } from '@listen-together/shared';

interface AuthState {
  user: UserDTO | null;
  token: string | null;
  setSession: (user: UserDTO, token: string) => void;
  clearSession: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      token: null,
      setSession: (user, token) => set({ user, token }),
      clearSession: () => set({ user: null, token: null }),
    }),
    {
      name: 'listen-together-auth',
    },
  ),
);
