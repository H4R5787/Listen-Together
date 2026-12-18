import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Navbar } from '../components/layout/Navbar';
import { LoginPage } from '../pages/LoginPage';
import { useAdminStore } from '../stores/adminStore';
import { useAuthStore } from '../stores/authStore';
import { useFirebaseAuthStore } from '../stores/firebaseAuthStore';

const mockGetAdminAuthStatus = vi.fn();
const mockSetupAdmin = vi.fn();
const mockLoginAdmin = vi.fn();
const mockCreateGuestSession = vi.fn();
const mockExchangeFirebaseSession = vi.fn();
const mockLogoutAccountSession = vi.fn();

const mockSignInWithFirebaseEmail = vi.fn();
const mockSignUpWithFirebaseEmail = vi.fn();
const mockSignInWithFirebaseGoogle = vi.fn();
const mockSignOutFirebase = vi.fn();

vi.mock('../lib/api', () => ({
  api: {
    getAdminAuthStatus: (...args: unknown[]) => mockGetAdminAuthStatus(...args),
    setupAdmin: (...args: unknown[]) => mockSetupAdmin(...args),
    loginAdmin: (...args: unknown[]) => mockLoginAdmin(...args),
    createGuestSession: (...args: unknown[]) => mockCreateGuestSession(...args),
    exchangeFirebaseSession: (...args: unknown[]) => mockExchangeFirebaseSession(...args),
    logoutAccountSession: (...args: unknown[]) => mockLogoutAccountSession(...args),
  },
}));

vi.mock('../lib/firebase', () => ({
  signInWithFirebaseEmail: (...args: unknown[]) => mockSignInWithFirebaseEmail(...args),
  signUpWithFirebaseEmail: (...args: unknown[]) => mockSignUpWithFirebaseEmail(...args),
  signInWithFirebaseGoogle: (...args: unknown[]) => mockSignInWithFirebaseGoogle(...args),
  consumeFirebaseRedirectResult: () => Promise.resolve(null),
  signOutFirebase: (...args: unknown[]) => mockSignOutFirebase(...args),
  subscribeToFirebaseAuth: () => () => undefined,
  isFirebaseInvalidCredentialError: (err: unknown) => {
    const code = (err as { code?: string })?.code ?? '';
    return (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    );
  },
  formatFirebaseSignInError: (err: unknown) => {
    const code = (err as { code?: string })?.code ?? '';
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found' ||
      code === 'auth/invalid-email'
    ) {
      return 'Email or password is incorrect';
    }
    return 'Unable to sign in';
  },
  formatFirebaseSignUpError: (err: unknown) => {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/email-already-in-use') {
      return 'User already exists. Please sign in';
    }
    return 'Unable to create account';
  },
  formatFirebaseGoogleError: (err: unknown) => {
    const code = (err as { code?: string })?.code ?? '';
    if (code === 'auth/operation-not-allowed') {
      return 'Google Sign-In is not enabled in Firebase Authentication.';
    }
    return 'Unable to sign in with Google.';
  },
}));

describe('Navbar & LoginPage Firebase Authentication', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAdminStore.getState().clearAdminToken();
    useAuthStore.getState().clearSession();
    useFirebaseAuthStore.getState().setFirebaseUser(null);
    mockGetAdminAuthStatus.mockResolvedValue({ setupRequired: false, envConfigured: true });
    mockSignOutFirebase.mockResolvedValue(undefined);
    mockLogoutAccountSession.mockResolvedValue({ ok: true });
    mockExchangeFirebaseSession.mockResolvedValue({
      user: {
        id: 'acc-1',
        displayName: 'Listener',
        avatarUrl: null,
        isGuest: false,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
      token: 'acc-jwt',
    });
  });

  it('shows Sign In instead of Admin in the public header', () => {
    render(
      <MemoryRouter>
        <Navbar />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: /Sign In/i })).toHaveAttribute('href', '/login');
    expect(screen.queryByRole('link', { name: /Admin/i })).not.toBeInTheDocument();
  });

  it('signs in verified user with Firebase email and password and redirects to /dashboard', async () => {
    mockSignInWithFirebaseEmail.mockResolvedValue({
      status: 'verified',
      user: {
        uid: 'fb-user-1',
        email: 'listener@example.com',
        emailVerified: true,
        getIdToken: vi.fn().mockResolvedValue('fb-id-token-1'),
      },
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Email or Username'), {
      target: { value: 'listener@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'secret123' },
    });

    const form = screen.getByLabelText('Email or Username').closest('form')!;
    fireEvent.submit(form);

    await waitFor(() => {
      expect(mockSignInWithFirebaseEmail).toHaveBeenCalledWith('listener@example.com', 'secret123');
    });

    expect(await screen.findByText('Dashboard Loaded')).toBeInTheDocument();
    expect(mockExchangeFirebaseSession).toHaveBeenCalledWith('fb-id-token-1');
    expect(useAuthStore.getState().token).toBe('acc-jwt');
    expect(useFirebaseAuthStore.getState().firebaseUser).toEqual({
      uid: 'fb-user-1',
      email: 'listener@example.com',
    });
  });

  it('blocks access and shows verification screen when an unverified user signs in', async () => {
    mockSignInWithFirebaseEmail.mockResolvedValue({
      status: 'unverified',
      email: 'unverified@example.com',
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Email or Username'), {
      target: { value: 'unverified@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'secret123' },
    });
    fireEvent.submit(screen.getByLabelText('Email or Username').closest('form')!);

    expect(
      await screen.findByText(
        /We have sent you a verification email to unverified@example\.com\. Please verify it and log in\./i,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Dashboard Loaded')).not.toBeInTheDocument();
    expect(useFirebaseAuthStore.getState().firebaseUser).toBeNull();

    const loginBtn = screen.getByRole('button', { name: 'Login' });
    expect(loginBtn).toBeInTheDocument();
    fireEvent.click(loginBtn);

    expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email or Username')).toHaveValue('unverified@example.com');
  });

  it('shows "Email or password is incorrect" when Firebase sign-in credentials fail', async () => {
    mockSignInWithFirebaseEmail.mockRejectedValue({ code: 'auth/invalid-credential' });
    mockLoginAdmin.mockRejectedValue(new Error('Invalid credentials'));

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Email or Username'), {
      target: { value: 'wrong@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'wrongpass' },
    });
    fireEvent.submit(screen.getByLabelText('Email or Username').closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent('Email or password is incorrect');
  });

  it('does not auto-sign in on registration and shows verification screen with Login button', async () => {
    mockSignUpWithFirebaseEmail.mockResolvedValue({
      email: 'newuser@example.com',
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }));

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'newuser@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'strongpass123' },
    });
    fireEvent.submit(screen.getByLabelText('Email').closest('form')!);

    await waitFor(() => {
      expect(mockSignUpWithFirebaseEmail).toHaveBeenCalledWith(
        'newuser@example.com',
        'strongpass123',
      );
    });

    expect(
      await screen.findByText(
        /We have sent you a verification email to newuser@example\.com\. Please verify it and log in\./i,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Dashboard Loaded')).not.toBeInTheDocument();
    expect(useFirebaseAuthStore.getState().firebaseUser).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Login' }));
    expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();
    expect(screen.getByLabelText('Email or Username')).toHaveValue('newuser@example.com');
  });

  it('shows "User already exists. Please sign in" on duplicate sign-up email', async () => {
    mockSignUpWithFirebaseEmail.mockRejectedValue({ code: 'auth/email-already-in-use' });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign Up' }));

    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'existing@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'password123' },
    });
    fireEvent.submit(screen.getByLabelText('Email').closest('form')!);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'User already exists. Please sign in',
    );
  });

  it('logs out from Navbar and redirects back to /login', async () => {
    useFirebaseAuthStore.getState().setFirebaseUser({
      uid: 'fb-user-1',
      email: 'listener@example.com',
    });

    render(
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route path="/dashboard" element={<Navbar />} />
          <Route path="/login" element={<div>Auth Screen</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Log Out/i }));

    await waitFor(() => {
      expect(mockSignOutFirebase).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText('Auth Screen')).toBeInTheDocument();
  });

  it('continues with Google via Firebase popup and redirects to /dashboard', async () => {
    mockSignInWithFirebaseGoogle.mockResolvedValue({
      status: 'verified',
      user: {
        uid: 'fb-google-1',
        email: 'googleuser@gmail.com',
        emailVerified: true,
        getIdToken: vi.fn().mockResolvedValue('fb-google-id-token'),
      },
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const googleBtn = await screen.findByRole('button', { name: /Continue with Google/i });
    fireEvent.click(googleBtn);

    await waitFor(() => {
      expect(mockSignInWithFirebaseGoogle).toHaveBeenCalledTimes(1);
    });

    expect(await screen.findByText('Dashboard Loaded')).toBeInTheDocument();
    expect(mockExchangeFirebaseSession).toHaveBeenCalledWith('fb-google-id-token');
    expect(useAuthStore.getState().token).toBe('acc-jwt');
    expect(useFirebaseAuthStore.getState().firebaseUser).toEqual({
      uid: 'fb-google-1',
      email: 'googleuser@gmail.com',
    });
  });

  it('shows an error and stays on /login if backend session sync fails after Google sign-in', async () => {
    mockSignInWithFirebaseGoogle.mockResolvedValue({
      status: 'verified',
      user: {
        uid: 'fb-google-2',
        email: 'googlefail@gmail.com',
        emailVerified: true,
        getIdToken: vi.fn().mockResolvedValue('fb-google-fail-token'),
      },
    });
    mockExchangeFirebaseSession.mockRejectedValueOnce(new Error('Backend unavailable'));

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const googleBtn = await screen.findByRole('button', { name: /Continue with Google/i });
    fireEvent.click(googleBtn);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not finish syncing your account session. Please try again.',
    );
    expect(mockSignOutFirebase).toHaveBeenCalledTimes(1);
    expect(useFirebaseAuthStore.getState().firebaseUser).toBeNull();
    expect(screen.queryByText('Dashboard Loaded')).not.toBeInTheDocument();
  });

  it('automatically redirects already-authenticated Google users from /login to /dashboard', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'acc-existing',
        displayName: 'Harsh',
        avatarUrl: null,
        isGuest: false,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
      'existing-account-jwt',
    );
    useFirebaseAuthStore.getState().setFirebaseUser({
      uid: 'fb-existing-1',
      email: 'harsh902888@gmail.com',
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Dashboard Loaded')).toBeInTheDocument();
  });

  it('respects safe internal ?redirect= targets after Google sign-in and blocks external open redirects', async () => {
    useAuthStore.getState().setSession(
      {
        id: 'acc-existing-2',
        displayName: 'Harsh',
        avatarUrl: null,
        isGuest: false,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
      'existing-account-jwt-2',
    );
    useFirebaseAuthStore.getState().setFirebaseUser({
      uid: 'fb-existing-2',
      email: 'harsh902888@gmail.com',
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/login?redirect=/profile']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
          <Route path="/profile" element={<div>Playlists Profile Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Playlists Profile Loaded')).toBeInTheDocument();
    unmount();

    render(
      <MemoryRouter initialEntries={['/login?redirect=https://evil.example/steal']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText('Dashboard Loaded')).toBeInTheDocument();
  });

  it('handles popup-to-redirect fallback gracefully without premature error', async () => {
    mockSignInWithFirebaseGoogle.mockResolvedValueOnce({ status: 'redirecting' });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const googleBtn = await screen.findByRole('button', { name: /Continue with Google/i });
    fireEvent.click(googleBtn);

    await waitFor(() => {
      expect(mockSignInWithFirebaseGoogle).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('handles Google popup close quietly and surfaces provider errors', async () => {
    mockSignInWithFirebaseGoogle
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce({ code: 'auth/operation-not-allowed' });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/dashboard" element={<div>Dashboard Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    const googleBtn = await screen.findByRole('button', { name: /Continue with Google/i });
    fireEvent.click(googleBtn);

    await waitFor(() => {
      expect(mockSignInWithFirebaseGoogle).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Dashboard Loaded')).not.toBeInTheDocument();

    fireEvent.click(googleBtn);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Google Sign-In is not enabled in Firebase Authentication.',
    );
  });

  it('allows signing in with admin email and redirects to /admin', async () => {
    mockSignInWithFirebaseEmail.mockRejectedValue({ code: 'auth/user-not-found' });
    mockLoginAdmin.mockResolvedValue({
      token: 'admin-jwt-token',
      admin: { username: 'admin', email: 'admin@listentogether.app' },
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/admin" element={<div>Admin Panel Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Sign In' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Email or Username'), {
      target: { value: 'admin@listentogether.app' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'AdminSecret99!' },
    });
    fireEvent.submit(screen.getByLabelText('Email or Username').closest('form')!);

    await waitFor(() => {
      expect(mockLoginAdmin).toHaveBeenCalledWith('admin@listentogether.app', 'AdminSecret99!');
    });

    expect(await screen.findByText('Admin Panel Loaded')).toBeInTheDocument();
  });

  it('supports first-run admin setup when redirected from /admin', async () => {
    mockGetAdminAuthStatus.mockResolvedValue({ setupRequired: true, envConfigured: false });
    mockSetupAdmin.mockResolvedValue({
      token: 'admin-jwt-setup',
      admin: { username: 'owner', email: 'owner@example.com' },
    });

    render(
      <MemoryRouter initialEntries={['/login?redirect=/admin']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/admin" element={<div>Admin Panel Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByRole('heading', { name: 'Create Admin Account' })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Username'), {
      target: { value: 'owner' },
    });
    fireEvent.change(screen.getByLabelText('Email (optional)'), {
      target: { value: 'owner@example.com' },
    });
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'OwnerPass123!' },
    });
    fireEvent.change(screen.getByLabelText('Confirm Password'), {
      target: { value: 'OwnerPass123!' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Credentials & Sign In/i }));

    await waitFor(() => {
      expect(mockSetupAdmin).toHaveBeenCalledWith({
        username: 'owner',
        email: 'owner@example.com',
        passcode: 'OwnerPass123!',
      });
    });

    expect(await screen.findByText('Admin Panel Loaded')).toBeInTheDocument();
  });

  it('supports guest listener sign-in from the same /login page', async () => {
    mockCreateGuestSession.mockResolvedValue({
      user: {
        id: 'u-1',
        displayName: 'Alex',
        avatarUrl: null,
        isGuest: true,
        createdAt: '2026-12-16T00:00:00.000Z',
      },
      token: 'guest-jwt',
    });

    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<div>Home Page Loaded</div>} />
        </Routes>
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Guest Listener' }));
    fireEvent.change(screen.getByLabelText('Display Name'), {
      target: { value: 'Alex' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Continue as Listener' }));

    await waitFor(() => {
      expect(mockCreateGuestSession).toHaveBeenCalledWith('Alex');
    });

    expect(await screen.findByText('Home Page Loaded')).toBeInTheDocument();
  });
});
