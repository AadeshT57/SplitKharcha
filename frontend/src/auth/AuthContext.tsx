import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../lib/api';
import { clearOfflineData } from '../lib/pwa';
import type { CurrentUser } from '../lib/types';

/** `signedOutTo` is set when the user logged out on purpose, so guards send them there instead of asking them to log in again. */
type AuthState = { status: 'loading' } | { status: 'anonymous'; signedOutTo?: string } | { status: 'authenticated'; user: CurrentUser };

type LoginInput = { email: string; password: string; totpCode?: string; recoveryCode?: string; rememberMe?: boolean };

type AuthContextValue = {
  state: AuthState;
  user: CurrentUser | null;
  login: (input: LoginInput) => Promise<CurrentUser>;
  logout: (redirectTo?: string) => Promise<void>;
  refresh: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

async function fetchAuthState(): Promise<AuthState> {
  try {
    const { user } = await api<{ user: CurrentUser }>('/auth/me');
    return { status: 'authenticated', user };
  } catch {
    return { status: 'anonymous' };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });

  const refresh = useCallback(async () => {
    setState(await fetchAuthState());
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchAuthState().then((next) => {
      if (!cancelled) setState(next);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onExpired = () => {
      void clearOfflineData();
      setState({ status: 'anonymous' });
    };
    window.addEventListener('sk:session-expired', onExpired);
    return () => window.removeEventListener('sk:session-expired', onExpired);
  }, []);

  const login = useCallback(async (input: LoginInput) => {
    const { user } = await api<{ user: CurrentUser }>('/auth/login', { method: 'POST', body: input });
    await clearOfflineData();
    setState({ status: 'authenticated', user });
    return user;
  }, []);

  const logout = useCallback(async (redirectTo = '/login') => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      await clearOfflineData();
      setState({ status: 'anonymous', signedOutTo: redirectTo });
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ state, user: state.status === 'authenticated' ? state.user : null, login, logout, refresh }),
    [state, login, logout, refresh],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

// eslint-disable-next-line react-refresh/only-export-components
export function homeFor(user: CurrentUser): string {
  return user.role === 'ADMIN' ? '/admin/dashboard' : '/app/dashboard';
}
