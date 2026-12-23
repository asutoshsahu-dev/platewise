import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, isAbortError, setUnauthorizedHandler } from '../api';
import { clearAllCache } from '../cache';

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
  const [sessionReady, setSessionReady] = useState(() => !session?.token);
  const [authNotice, setAuthNotice] = useState('');

  const persist = useCallback((authResp) => {
    clearAllCache();
    const next = { token: authResp.access_token, user: authResp.user };
    setSession(next);
    setSessionReady(true);
    setAuthNotice('');
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors in restricted browsing modes.
    }
    return next;
  }, []);

  const login = useCallback(
    async (identifier, password, expectedRole = null) =>
      persist(
        await api.login({
          identifier,
          password,
          ...(expectedRole ? { expected_role: expectedRole } : {}),
        }),
      ),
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

  const logout = useCallback((noticeMessage = '') => {
    clearAllCache();
    setSession(null);
    setSessionReady(true);
    setAuthNotice(typeof noticeMessage === 'string' ? noticeMessage : '');
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage access errors.
    }
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      logout('Your session expired — please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  // Verify stored token against the server on startup so tampered localStorage roles
  // or expired tokens never expose the wrong role's dashboard.
  useEffect(() => {
    const initial = loadStoredSession();
    if (!initial?.token) {
      setSessionReady(true);
      return undefined;
    }
    const controller = new AbortController();
    let cancelled = false;
    api
      .getMe(initial.token, { signal: controller.signal, timeoutMs: 12000 })
      .then((verifiedUser) => {
        if (cancelled) return;
        setSession((prev) => {
          if (!prev?.token) return prev;
          const next = { ...prev, user: verifiedUser };
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
          } catch {
            // Ignore storage errors.
          }
          return next;
        });
      })
      .catch((err) => {
        if (cancelled || isAbortError(err)) return;
        if (err?.status === 401) {
          logout('Your session expired — please sign in again.');
        }
        // On transient network failure keep session ready instead of force-logging out.
      })
      .finally(() => {
        if (!cancelled) setSessionReady(true);
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [logout]);

  const value = useMemo(
    () => ({
      token: session?.token ?? null,
      user: session?.user ?? null,
      isAuthenticated: Boolean(session?.token && session?.user),
      sessionReady,
      authNotice,
      clearAuthNotice: () => setAuthNotice(''),
      login,
      updateUser,
      logout: () => logout(''),
    }),
    [session, sessionReady, authNotice, login, updateUser, logout],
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
