import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AdminPage } from './pages/AdminPage';
import { CreateRoomPage } from './pages/CreateRoomPage';
import { JoinRoomPage } from './pages/JoinRoomPage';
import { LandingPage } from './pages/LandingPage';
import { ListeningRoomPage } from './pages/ListeningRoomPage';
import { LoginPage } from './pages/LoginPage';
import { ProfilePage } from './pages/ProfilePage';
import { RoomSettingsPage } from './pages/RoomSettingsPage';
import { useFirebaseAuthStore } from './stores/firebaseAuthStore';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function DashboardRoute() {
  const firebaseUser = useFirebaseAuthStore((s) => s.firebaseUser);
  const authInitialized = useFirebaseAuthStore((s) => s.authInitialized);

  if (!authInitialized) {
    return (
      <div className="min-h-screen bg-obsidian-950 flex items-center justify-center text-sm text-zinc-400">
        Restoring your session...
      </div>
    );
  }

  if (!firebaseUser) {
    return <Navigate to="/login" replace />;
  }

  return <LandingPage />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/dashboard" element={<DashboardRoute />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signin" element={<LoginPage />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/create" element={<CreateRoomPage />} />
          <Route path="/join" element={<JoinRoomPage />} />
          <Route path="/join/:inviteCode" element={<JoinRoomPage />} />
          <Route path="/room/:roomId" element={<ListeningRoomPage />} />
          <Route path="/room/:roomId/settings" element={<RoomSettingsPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
