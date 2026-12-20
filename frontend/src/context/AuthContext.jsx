import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { api } from '../api';

const STORAGE_KEY = 'platewise_session_v1';
const AuthContext = createContext(null);

function loadStoredSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.token || !parsed?.user?.role) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(loadStoredSession);

  const persist = useCallback((authResp) => {
    const next = { token: authResp.access_token, user: authResp.user };
    setSession(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors in restricted browsing modes.
    }
    return next;
  }, []);

  const login = useCallback(
    async (email, password) => persist(await api.login({ email, password })),
    [persist],
  );

  const register = useCallback(
    async (payload) => persist(await api.register(payload)),
    [persist],
  );

  const demoLogin = useCallback(
    async (role) => persist(await api.demoLogin(role)),
    [persist],
  );

  const updateUser = useCallback((nextUser) => {
    setSession((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, user: nextUser };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      } catch {
        // Ignore storage quota errors.
      }
      return updated;
    });
  }, []);

  const logout = useCallback(() => {
    setSession(null);
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  const value = useMemo(
    () => ({
      token: session?.token ?? null,
      user: session?.user ?? null,
      isAuthenticated: Boolean(session?.token),
      login,
      register,
      demoLogin,
      updateUser,
      logout,
    }),
    [session, login, register, demoLogin, updateUser, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
