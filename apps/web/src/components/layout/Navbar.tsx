import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Headphones, ListMusic, Plus, LogIn, LogOut, User } from 'lucide-react';
import { useAdminStore } from '../../stores/adminStore';
import { useAuthStore } from '../../stores/authStore';
import { useFirebaseAuthStore } from '../../stores/firebaseAuthStore';
import { Avatar } from '../common/Avatar';
import { GuestProfileModal } from '../common/GuestProfileModal';

export function Navbar() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const adminToken = useAdminStore((s) => s.adminToken);
  const firebaseUser = useFirebaseAuthStore((s) => s.firebaseUser);
  const logoutFirebaseUser = useFirebaseAuthStore((s) => s.logoutFirebaseUser);
  const [profileOpen, setProfileOpen] = useState(false);

  async function handleLogout() {
    await logoutFirebaseUser();
    navigate('/login');
  }

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-obsidian-950/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link to={firebaseUser ? '/dashboard' : '/'} className="flex items-center gap-2.5 group">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 group-hover:bg-emerald-500/20 transition">
              <Headphones className="h-5 w-5" />
            </div>
            <span className="text-base font-semibold tracking-tight text-white">
              Listen Together
            </span>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3">
            {adminToken && (
              <Link
                to="/admin"
                className="inline-flex items-center rounded-xl px-3 py-2 text-sm font-medium text-emerald-300 hover:text-emerald-200 hover:bg-white/[0.06] transition whitespace-nowrap shrink-0"
              >
                Admin Panel
              </Link>
            )}

            {firebaseUser ? (
              <>
                <Link
                  to="/profile"
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-emerald-300 hover:text-emerald-200 hover:bg-white/[0.06] transition whitespace-nowrap shrink-0"
                >
                  <ListMusic className="h-4 w-4" />
                  <span>Playlists</span>
                </Link>
                {firebaseUser.email && (
                  <span className="hidden lg:inline text-xs text-zinc-400 max-w-[160px] truncate">
                    {firebaseUser.email}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition whitespace-nowrap shrink-0"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Log Out</span>
                </button>
              </>
            ) : (
              !adminToken && (
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition whitespace-nowrap shrink-0"
                >
                  <User className="h-4 w-4" />
                  <span>Sign In</span>
                </Link>
              )
            )}

            <Link
              to="/join"
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-zinc-300 hover:text-white hover:bg-white/[0.06] transition whitespace-nowrap shrink-0"
            >
              <LogIn className="h-4 w-4" />
              <span className="hidden sm:inline">Join Room</span>
            </Link>
            <Link
              to="/create"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-sm font-semibold text-zinc-950 transition"
            >
              <Plus className="h-4 w-4" />
              <span>Create Room</span>
            </Link>

            {user && (
              <button
                type="button"
                onClick={() => setProfileOpen(true)}
                className="ml-1 flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.04] pl-1.5 pr-3 py-1 hover:bg-white/[0.08] transition"
                title="Edit display name"
              >
                <Avatar name={user.displayName} avatarUrl={user.avatarUrl} size="sm" />
                <span className="hidden md:inline text-xs font-medium text-zinc-200 max-w-[110px] truncate">
                  {user.displayName}
                </span>
              </button>
            )}
          </nav>
        </div>
      </header>

      <GuestProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />
    </>
  );
}
