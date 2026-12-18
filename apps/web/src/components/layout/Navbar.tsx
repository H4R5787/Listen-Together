import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Headphones,
  ListMusic,
  LogIn,
  LogOut,
  Menu,
  Plus,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useAdminStore } from '../../stores/adminStore';
import { useAuthStore } from '../../stores/authStore';
import { useFirebaseAuthStore } from '../../stores/firebaseAuthStore';
import { Avatar } from '../common/Avatar';
import { GuestProfileModal } from '../common/GuestProfileModal';

export function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const adminToken = useAdminStore((s) => s.adminToken);
  const firebaseUser = useFirebaseAuthStore((s) => s.firebaseUser);
  const logoutFirebaseUser = useFirebaseAuthStore((s) => s.logoutFirebaseUser);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  async function handleLogout() {
    setMobileMenuOpen(false);
    await logoutFirebaseUser();
    navigate('/login');
  }

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-obsidian-950/90 backdrop-blur-xl">
        <div className="mx-auto flex h-14 sm:h-16 max-w-7xl items-center justify-between gap-2 px-4 sm:px-6">
          <Link
            to={firebaseUser ? '/dashboard' : '/'}
            className="flex items-center gap-2.5 group min-w-0 shrink-0 whitespace-nowrap"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 group-hover:bg-emerald-500/20 transition shrink-0">
              <Headphones className="h-5 w-5" />
            </div>
            <span className="text-sm sm:text-base font-semibold tracking-tight text-white whitespace-nowrap">
              Listen Together
            </span>
          </Link>

          {/* Desktop & Tablet Navigation */}
          <nav className="hidden md:flex items-center gap-1.5 lg:gap-2.5">
            {adminToken && (
              <Link
                to="/admin"
                className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium text-emerald-300 hover:text-emerald-200 hover:bg-white/[0.06] transition whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>Admin Panel</span>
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
                  <span className="hidden xl:inline text-xs text-zinc-400 max-w-[160px] truncate">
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
              <span>Join Room</span>
            </Link>
            <Link
              to="/create"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-sm font-semibold text-zinc-950 transition whitespace-nowrap shrink-0"
            >
              <Plus className="h-4 w-4" />
              <span>Create Room</span>
            </Link>

            {user && (
              <button
                type="button"
                onClick={() => setProfileOpen(true)}
                className="ml-1 flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.04] pl-1.5 pr-3 py-1 hover:bg-white/[0.08] transition shrink-0"
                title="Edit display name"
              >
                <Avatar name={user.displayName} avatarUrl={user.avatarUrl} size="sm" />
                <span className="hidden lg:inline text-xs font-medium text-zinc-200 max-w-[110px] truncate">
                  {user.displayName}
                </span>
              </button>
            )}
          </nav>

          {/* Mobile Compact Actions + Menu Drawer Trigger */}
          <div className="flex md:hidden items-center gap-2 shrink-0">
            <Link
              to="/create"
              className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 text-xs font-semibold text-zinc-950 transition whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Create</span>
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08] hover:text-white transition"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-white/[0.06] bg-obsidian-950/95 px-4 py-3 space-y-1.5">
            <Link
              to="/join"
              className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-200 hover:bg-white/[0.06] transition"
            >
              <LogIn className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Join Room</span>
            </Link>

            <Link
              to="/create"
              className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-200 hover:bg-white/[0.06] transition"
            >
              <Plus className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>Create Listening Room</span>
            </Link>

            {firebaseUser ? (
              <Link
                to="/profile"
                className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-emerald-300 hover:bg-white/[0.06] transition"
              >
                <ListMusic className="h-4 w-4 shrink-0" />
                <span>My Profile &amp; Playlists</span>
              </Link>
            ) : (
              !adminToken && (
                <Link
                  to="/login"
                  className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-zinc-200 hover:bg-white/[0.06] transition"
                >
                  <User className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>Sign In / Create Account</span>
                </Link>
              )
            )}

            {adminToken && (
              <Link
                to="/admin"
                className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium text-emerald-300 hover:bg-white/[0.06] transition"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>Admin Panel</span>
              </Link>
            )}

            {user && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setProfileOpen(true);
                }}
                className="flex h-11 w-full items-center justify-between rounded-xl px-3 text-left text-sm font-medium text-zinc-200 hover:bg-white/[0.06] transition"
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Avatar name={user.displayName} avatarUrl={user.avatarUrl} size="sm" />
                  <span className="truncate">{user.displayName}</span>
                </span>
                <span className="text-xs text-zinc-400 shrink-0">Edit name</span>
              </button>
            )}

            {firebaseUser && (
              <div className="pt-1 border-t border-white/[0.06] flex items-center justify-between gap-2 px-3 py-1.5">
                {firebaseUser.email && (
                  <span className="text-xs text-zinc-400 truncate">{firebaseUser.email}</span>
                )}
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 text-xs font-medium text-zinc-200 hover:bg-white/[0.08] shrink-0"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Log Out</span>
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      <GuestProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} />
    </>
  );
}
