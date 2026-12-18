import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { AdminAuthStatusDTO } from '@listen-together/shared';
import { Headphones, Loader2, Lock, MailCheck, ShieldCheck, UserPlus } from 'lucide-react';
import { Navbar } from '../components/layout/Navbar';
import { api } from '../lib/api';
import {
  formatFirebaseGoogleError,
  formatFirebaseSignInError,
  formatFirebaseSignUpError,
  isFirebaseInvalidCredentialError,
  signInWithFirebaseEmail,
  signInWithFirebaseGoogle,
  signOutFirebase,
  signUpWithFirebaseEmail,
} from '../lib/firebase';
import { useAdminStore } from '../stores/adminStore';
import { useAuthStore } from '../stores/authStore';
import {
  ensureRegisteredBackendSession,
  syncBackendAccountSession,
  useFirebaseAuthStore,
} from '../stores/firebaseAuthStore';

type LoginTab = 'account' | 'guest';
type AccountMode = 'signin' | 'signup' | 'adminSetup';

function resolveSafeRedirect(
  raw: string | null,
  fallback: string,
  disallowPaths: string[] = [],
): string {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return fallback;
  }
  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') return fallback;
    const path = parsed.pathname;
    if (
      path === '/login' ||
      path === '/signin' ||
      disallowPaths.some((blocked) => path === blocked || path.startsWith(`${blocked}/`))
    ) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}` || fallback;
  } catch {
    return fallback;
  }
}

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const { adminToken, adminProfile, setAdminSession, clearAdminToken } = useAdminStore();
  const { user, token, setSession } = useAuthStore();
  const {
    firebaseUser,
    authInitialized,
    backendSyncStatus,
    backendSyncError,
    redirectVerificationEmail,
    setFirebaseUser,
    clearAuthError,
    clearRedirectVerificationEmail,
    logoutFirebaseUser,
  } = useFirebaseAuthStore();

  const redirectTarget = searchParams.get('redirect');
  const accountDestination = resolveSafeRedirect(redirectTarget, '/dashboard', ['/admin']);
  const guestDestination = resolveSafeRedirect(redirectTarget, '/', ['/admin', '/dashboard', '/profile']);

  const [tab, setTab] = useState<LoginTab>('account');
  const [accountMode, setAccountMode] = useState<AccountMode>('signin');
  const [authStatus, setAuthStatus] = useState<AdminAuthStatusDTO | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);

  // Account sign-in / sign-up / admin setup state
  const [identifier, setIdentifier] = useState('');
  const [signUpEmail, setSignUpEmail] = useState('');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [accountError, setAccountError] = useState<string | null>(null);
  const [verificationEmail, setVerificationEmail] = useState<string | null>(null);
  const [submittingAccount, setSubmittingAccount] = useState(false);
  const [submittingGoogle, setSubmittingGoogle] = useState(false);

  // Listener guest state
  const [guestName, setGuestName] = useState(user?.displayName ?? '');
  const [guestError, setGuestError] = useState<string | null>(null);
  const [submittingGuest, setSubmittingGuest] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setStatusLoading(true);
    api
      .getAdminAuthStatus()
      .then((status) => {
        if (!cancelled) {
          setAuthStatus(status);
          if (status.setupRequired && redirectTarget === '/admin') {
            setAccountMode('adminSetup');
          }
        }
      })
      .catch(() => {
        if (!cancelled) {
          setAuthStatus({ setupRequired: false, envConfigured: false });
        }
      })
      .finally(() => {
        if (!cancelled) setStatusLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [redirectTarget]);

  useEffect(() => {
    if (redirectVerificationEmail) {
      setVerificationEmail(redirectVerificationEmail);
      clearRedirectVerificationEmail();
    }
  }, [redirectVerificationEmail, clearRedirectVerificationEmail]);

  const hasRegisteredAccountSession = Boolean(token) && Boolean(user && !user.isGuest);

  useEffect(() => {
    if (!authInitialized || adminToken || !firebaseUser) return;
    if (submittingGoogle || submittingAccount) return;
    if (backendSyncStatus === 'error') return;

    if (backendSyncStatus === 'idle' && !hasRegisteredAccountSession) {
      void ensureRegisteredBackendSession();
      return;
    }

    if (backendSyncStatus === 'synced' || (backendSyncStatus !== 'syncing' && hasRegisteredAccountSession)) {
      navigate(accountDestination, { replace: true });
    }
  }, [
    accountDestination,
    adminToken,
    authInitialized,
    backendSyncStatus,
    firebaseUser,
    hasRegisteredAccountSession,
    navigate,
    submittingAccount,
    submittingGoogle,
  ]);

  function switchAccountMode(nextMode: AccountMode) {
    setAccountMode(nextMode);
    setAccountError(null);
    clearAuthError();
    setVerificationEmail(null);
    setPassword('');
    setConfirmPassword('');
  }

  function handleReturnToLogin() {
    if (verificationEmail) {
      setIdentifier(verificationEmail);
    }
    setVerificationEmail(null);
    setTab('account');
    setAccountMode('signin');
    setAccountError(null);
    clearAuthError();
    setPassword('');
  }

  async function handleGoogleSignIn() {
    setAccountError(null);
    clearAuthError();
    setSubmittingGoogle(true);
    try {
      const result = await signInWithFirebaseGoogle();
      if (!result) return;
      if (result.status === 'redirecting') {
        return;
      }
      if (result.status === 'unverified') {
        setFirebaseUser(null);
        setPassword('');
        setVerificationEmail(result.email);
        return;
      }
      const synced = await syncBackendAccountSession(result.user);
      if (!synced) {
        if (typeof signOutFirebase === 'function') {
          await signOutFirebase().catch(() => undefined);
        }
        setFirebaseUser(null);
        setAccountError('Could not finish syncing your account session. Please try again.');
        return;
      }
      setFirebaseUser({ uid: result.user.uid, email: result.user.email });
      navigate(accountDestination, { replace: true });
    } catch (err) {
      setAccountError(formatFirebaseGoogleError(err));
    } finally {
      setSubmittingGoogle(false);
    }
  }

  async function handleAccountSubmit(e: FormEvent) {
    e.preventDefault();
    setAccountError(null);

    if (accountMode === 'adminSetup') {
      if (password.length < 8) {
        setAccountError('Password must be at least 8 characters.');
        return;
      }
      const cleanUsername = setupUsername.trim();
      if (cleanUsername.length < 2) {
        setAccountError('Admin username must be at least 2 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setAccountError('Passwords do not match.');
        return;
      }

      setSubmittingAccount(true);
      try {
        const res = await api.setupAdmin({
          username: cleanUsername,
          email: setupEmail.trim() || undefined,
          passcode: password,
        });
        setAdminSession(res.token, res.admin);
        navigate('/admin', { replace: true });
      } catch (err) {
        setAccountError(err instanceof Error ? err.message : 'Unable to save admin credentials');
      } finally {
        setSubmittingAccount(false);
      }
      return;
    }

    if (accountMode === 'signup') {
      const cleanEmail = signUpEmail.trim();
      if (!cleanEmail) {
        setAccountError('Please enter your email.');
        return;
      }
      if (password.length < 6) {
        setAccountError('Password must be at least 6 characters.');
        return;
      }

      setSubmittingAccount(true);
      try {
        const result = await signUpWithFirebaseEmail(cleanEmail, password);
        setFirebaseUser(null);
        setPassword('');
        setVerificationEmail(result.email);
      } catch (err) {
        setAccountError(formatFirebaseSignUpError(err));
      } finally {
        setSubmittingAccount(false);
      }
      return;
    }

    // Sign In mode: Firebase Email & Password authentication (plus admin username/email sign-in)
    const cleanIdentifier = identifier.trim();
    if (!cleanIdentifier) {
      setAccountError('Please enter your email or username.');
      return;
    }
    if (!password) {
      setAccountError('Email or password is incorrect');
      return;
    }

    setSubmittingAccount(true);
    try {
      const isEmailInput = cleanIdentifier.includes('@');

      if (!isEmailInput) {
        try {
          const res = await api.loginAdmin(cleanIdentifier, password);
          setAdminSession(res.token, res.admin);
          navigate('/admin', { replace: true });
          return;
        } catch {
          setAccountError('Email or password is incorrect');
          return;
        }
      }

      try {
        const result = await signInWithFirebaseEmail(cleanIdentifier, password);
        if (result.status === 'unverified') {
          setFirebaseUser(null);
          setPassword('');
          setVerificationEmail(result.email);
          return;
        }
        const synced = await syncBackendAccountSession(result.user);
        if (!synced) {
          if (typeof signOutFirebase === 'function') {
            await signOutFirebase().catch(() => undefined);
          }
          setFirebaseUser(null);
          setAccountError('Could not finish syncing your account session. Please try again.');
          return;
        }
        setFirebaseUser({ uid: result.user.uid, email: result.user.email });
        navigate(accountDestination, { replace: true });
        return;
      } catch (firebaseErr) {
        if (isFirebaseInvalidCredentialError(firebaseErr) && !authStatus?.setupRequired) {
          try {
            const res = await api.loginAdmin(cleanIdentifier, password);
            setAdminSession(res.token, res.admin);
            navigate('/admin', { replace: true });
            return;
          } catch {
            setAccountError('Email or password is incorrect');
            return;
          }
        }
        setAccountError(formatFirebaseSignInError(firebaseErr));
      }
    } finally {
      setSubmittingAccount(false);
    }
  }

  async function handleGuestSubmit(e: FormEvent) {
    e.preventDefault();
    setGuestError(null);

    const trimmed = guestName.trim();
    if (!trimmed) {
      setGuestError('Please enter a display name.');
      return;
    }

    setSubmittingGuest(true);
    try {
      const res = await api.createGuestSession(trimmed);
      setSession(res.user, res.token);
      navigate(guestDestination, { replace: true });
    } catch (err) {
      setGuestError(err instanceof Error ? err.message : 'Could not sign in as listener');
    } finally {
      setSubmittingGuest(false);
    }
  }

  const isSetup = accountMode === 'adminSetup';
  const isSignUp = accountMode === 'signup';
  const canShowAdminSetupLink = Boolean(authStatus?.setupRequired) && !isSetup;
  const displayedAccountError = accountError ?? backendSyncError;

  return (
    <div className="min-h-screen bg-obsidian-950 text-zinc-100 flex flex-col">
      <Navbar />

      <main className="flex-1 flex items-center justify-center px-4 py-10 sm:px-6">
        <div className="w-full max-w-md rounded-2xl border border-white/[0.08] bg-obsidian-900 p-6 sm:p-8 shadow-xl shadow-black/30">
          {adminToken ? (
            <div className="space-y-5 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-white">Signed In</h1>
                <p className="mt-1 text-sm text-zinc-400">
                  Signed in as{' '}
                  <span className="font-medium text-white">
                    {adminProfile?.email ?? adminProfile?.username ?? 'Admin'}
                  </span>
                </p>
              </div>
              <div className="flex flex-col gap-2.5 pt-1">
                <Link
                  to="/admin"
                  className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition"
                >
                  Open Admin Panel
                </Link>
                <button
                  type="button"
                  onClick={() => clearAdminToken()}
                  className="w-full rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2.5 text-sm font-medium text-zinc-200 transition"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : verificationEmail ? (
            <div className="space-y-5 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                <MailCheck className="h-6 w-6" />
              </div>
              <div className="space-y-2">
                <h1 className="text-xl font-bold text-white">Verify Your Email</h1>
                <p className="text-sm text-zinc-200 leading-relaxed">
                  {`We have sent you a verification email to ${verificationEmail}. Please verify it and log in.`}
                </p>
              </div>
              <div className="pt-1">
                <button
                  type="button"
                  onClick={handleReturnToLogin}
                  className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition"
                >
                  Login
                </button>
              </div>
            </div>
          ) : firebaseUser ? (
            backendSyncStatus === 'error' ? (
              <div className="space-y-5 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-white">Session Sync Failed</h1>
                  <p className="mt-1 text-sm text-zinc-400">
                    Signed in as{' '}
                    <span className="font-medium text-white">{firebaseUser.email}</span>
                  </p>
                </div>
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                >
                  {displayedAccountError ||
                    'Could not finish syncing your account session. Please try again.'}
                </div>
                <div className="flex flex-col gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void ensureRegisteredBackendSession(true)}
                    className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition"
                  >
                    Retry Session Sync
                  </button>
                  <button
                    type="button"
                    onClick={() => void logoutFirebaseUser()}
                    className="w-full rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2.5 text-sm font-medium text-zinc-200 transition"
                  >
                    Log Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-5 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
                <div>
                  <h1 className="text-xl font-bold text-white">Redirecting to Dashboard</h1>
                  <p className="mt-1 text-sm text-zinc-400">
                    Signed in as{' '}
                    <span className="font-medium text-white">{firebaseUser.email}</span>
                  </p>
                </div>
                <div className="flex flex-col gap-2.5 pt-1">
                  <Link
                    to={accountDestination}
                    className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition"
                  >
                    Go to Dashboard
                  </Link>
                  <button
                    type="button"
                    onClick={() => void logoutFirebaseUser()}
                    className="w-full rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2.5 text-sm font-medium text-zinc-200 transition"
                  >
                    Log Out
                  </button>
                </div>
              </div>
            )
          ) : (
            <>
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-400 shrink-0">
                  {tab === 'guest' ? (
                    <Headphones className="h-5 w-5" />
                  ) : isSetup ? (
                    <ShieldCheck className="h-5 w-5" />
                  ) : isSignUp ? (
                    <UserPlus className="h-5 w-5" />
                  ) : (
                    <Lock className="h-5 w-5" />
                  )}
                </div>
                <div>
                  <h1 className="text-lg font-semibold text-white">
                    {tab === 'guest'
                      ? 'Listener Sign In'
                      : isSetup
                        ? 'Create Admin Account'
                        : isSignUp
                          ? 'Sign Up'
                          : 'Sign In'}
                  </h1>
                  <p className="text-xs text-zinc-400">
                    {tab === 'guest'
                      ? 'Enter a display name to create or join listening rooms.'
                      : isSetup
                        ? 'Set up your admin username, email, and password to unlock management access.'
                        : isSignUp
                          ? 'Create an account with your email and password.'
                          : 'Sign in with your email and password.'}
                  </p>
                </div>
              </div>

              <div className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-obsidian-950 p-1">
                <button
                  type="button"
                  onClick={() => setTab('account')}
                  className={`rounded-lg py-2 text-xs font-medium transition ${
                    tab === 'account'
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Account Sign In
                </button>
                <button
                  type="button"
                  onClick={() => setTab('guest')}
                  className={`rounded-lg py-2 text-xs font-medium transition ${
                    tab === 'guest'
                      ? 'bg-white/[0.1] text-white'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Guest Listener
                </button>
              </div>

              {tab === 'account' ? (
                statusLoading ? (
                  <div className="mt-6 space-y-3">
                    <div className="h-10 rounded-xl bg-white/[0.04] animate-pulse" />
                    <div className="h-10 rounded-xl bg-white/[0.04] animate-pulse" />
                    <div className="h-10 rounded-xl bg-white/[0.04] animate-pulse" />
                  </div>
                ) : (
                  <form onSubmit={handleAccountSubmit} className="mt-5 space-y-4">
                    {!isSetup && (
                      <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.06] bg-obsidian-950/60 p-1">
                        <button
                          type="button"
                          onClick={() => switchAccountMode('signin')}
                          className={`rounded-lg py-1.5 text-xs font-medium transition ${
                            accountMode === 'signin'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Sign In
                        </button>
                        <button
                          type="button"
                          onClick={() => switchAccountMode('signup')}
                          className={`rounded-lg py-1.5 text-xs font-medium transition ${
                            accountMode === 'signup'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'text-zinc-400 hover:text-white'
                          }`}
                        >
                          Sign Up
                        </button>
                      </div>
                    )}

                    {isSetup ? (
                      <>
                        <div>
                          <label
                            htmlFor="admin-setup-username"
                            className="block text-xs font-medium text-zinc-300 mb-1.5"
                          >
                            Username
                          </label>
                          <input
                            id="admin-setup-username"
                            type="text"
                            autoComplete="username"
                            required
                            minLength={2}
                            maxLength={64}
                            value={setupUsername}
                            onChange={(e) => setSetupUsername(e.target.value)}
                            placeholder="e.g., admin"
                            className="w-full rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="admin-setup-email"
                            className="block text-xs font-medium text-zinc-300 mb-1.5"
                          >
                            Email (optional)
                          </label>
                          <input
                            id="admin-setup-email"
                            type="email"
                            autoComplete="email"
                            maxLength={254}
                            value={setupEmail}
                            onChange={(e) => setSetupEmail(e.target.value)}
                            placeholder="you@example.com"
                            className="w-full rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                          />
                        </div>
                      </>
                    ) : isSignUp ? (
                      <div>
                        <label
                          htmlFor="signup-email"
                          className="block text-xs font-medium text-zinc-300 mb-1.5"
                        >
                          Email
                        </label>
                        <input
                          id="signup-email"
                          type="email"
                          autoComplete="email"
                          required
                          maxLength={254}
                          value={signUpEmail}
                          onChange={(e) => setSignUpEmail(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                        />
                      </div>
                    ) : (
                      <div>
                        <label
                          htmlFor="login-identifier"
                          className="block text-xs font-medium text-zinc-300 mb-1.5"
                        >
                          Email or Username
                        </label>
                        <input
                          id="login-identifier"
                          type="text"
                          autoComplete="email"
                          required
                          maxLength={254}
                          value={identifier}
                          onChange={(e) => setIdentifier(e.target.value)}
                          placeholder="you@example.com"
                          className="w-full rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                        />
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-medium text-zinc-300 mb-1.5"
                      >
                        Password
                      </label>
                      <input
                        id="login-password"
                        type="password"
                        autoComplete={isSetup || isSignUp ? 'new-password' : 'current-password'}
                        required
                        minLength={isSetup ? 8 : 6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isSetup ? 'Minimum 8 characters' : 'Minimum 6 characters'}
                        className="w-full rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                      />
                    </div>

                    {isSetup && (
                      <div>
                        <label
                          htmlFor="login-confirm-password"
                          className="block text-xs font-medium text-zinc-300 mb-1.5"
                        >
                          Confirm Password
                        </label>
                        <input
                          id="login-confirm-password"
                          type="password"
                          autoComplete="new-password"
                          required
                          minLength={8}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                        />
                      </div>
                    )}

                    {displayedAccountError && (
                      <div
                        role="alert"
                        className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                      >
                        {displayedAccountError}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submittingAccount || submittingGoogle}
                      className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition disabled:opacity-50"
                    >
                      {submittingAccount
                        ? isSignUp
                          ? 'Creating Account...'
                          : 'Signing In...'
                        : isSetup
                          ? 'Save Credentials & Sign In'
                          : isSignUp
                            ? 'Create Account'
                            : 'Sign In'}
                    </button>

                    {!isSetup && (
                      <>
                        <div className="relative flex items-center py-1">
                          <div className="flex-grow border-t border-white/[0.08]" />
                          <span className="mx-3 shrink text-[11px] uppercase tracking-wider text-zinc-500">
                            or
                          </span>
                          <div className="flex-grow border-t border-white/[0.08]" />
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleGoogleSignIn()}
                          disabled={submittingAccount || submittingGoogle}
                          className="w-full inline-flex items-center justify-center gap-2.5 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2.5 text-sm font-medium text-white transition disabled:opacity-50"
                        >
                          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                            <path
                              fill="#4285F4"
                              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                            />
                            <path
                              fill="#34A853"
                              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                            />
                            <path
                              fill="#FBBC05"
                              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                            />
                            <path
                              fill="#EA4335"
                              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                            />
                          </svg>
                          <span>
                            {submittingGoogle ? 'Connecting to Google...' : 'Continue with Google'}
                          </span>
                        </button>
                      </>
                    )}

                    {isSetup ? (
                      <button
                        type="button"
                        onClick={() => switchAccountMode('signin')}
                        className="w-full text-center text-xs text-zinc-400 hover:text-zinc-200 transition"
                      >
                        Back to Sign In
                      </button>
                    ) : canShowAdminSetupLink ? (
                      <button
                        type="button"
                        onClick={() => switchAccountMode('adminSetup')}
                        className="w-full text-center text-xs text-zinc-400 hover:text-zinc-200 transition"
                      >
                        First-time server setup? Create Admin Account
                      </button>
                    ) : null}
                  </form>
                )
              ) : (
                <form onSubmit={handleGuestSubmit} className="mt-5 space-y-4">
                  <div>
                    <label
                      htmlFor="guest-display-name"
                      className="block text-xs font-medium text-zinc-300 mb-1.5"
                    >
                      Display Name
                    </label>
                    <input
                      id="guest-display-name"
                      type="text"
                      required
                      maxLength={32}
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="e.g., Alex"
                      className="w-full rounded-xl border border-white/[0.1] bg-obsidian-950 px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:border-emerald-400/60 focus:outline-none"
                    />
                  </div>

                  {guestError && (
                    <div
                      role="alert"
                      className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
                    >
                      {guestError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submittingGuest}
                    className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-sm font-semibold text-zinc-950 transition disabled:opacity-50"
                  >
                    {submittingGuest ? 'Continuing...' : 'Continue as Listener'}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
