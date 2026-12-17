import type { AdminProfileDTO } from '@listen-together/shared';
import { create } from 'zustand';

interface AdminAuthState {
  adminToken: string | null;
  adminProfile: AdminProfileDTO | null;
  setAdminSession: (token: string, profile: AdminProfileDTO) => void;
  clearAdminToken: () => void;
}

// Keep admin session token and profile strictly in memory (never localStorage/sessionStorage).
export const useAdminStore = create<AdminAuthState>((set) => ({
  adminToken: null,
  adminProfile: null,
  setAdminSession: (adminToken, adminProfile) => set({ adminToken, adminProfile }),
  clearAdminToken: () => set({ adminToken: null, adminProfile: null }),
}));
