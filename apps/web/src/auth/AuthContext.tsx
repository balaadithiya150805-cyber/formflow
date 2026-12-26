import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import type { PlatformRole } from '@formflow/shared';
import { apiFetch, refreshAccessToken, setAccessToken } from '../lib/api';

export interface SessionUser {
  id: string;
  email?: string;
  displayName?: string;
  tenantId: string;
  tenantCode?: string;
  role: PlatformRole;
}

interface AuthContextValue {
  user: SessionUser | null;
  loading: boolean;
  login: (params: { email: string; password: string; tenantCode: string }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const token = await refreshAccessToken();
        if (!token) {
          if (active) setUser(null);
          return;
        }
        const me = await apiFetch<{
          user: { sub: string; tenantId: string; role: PlatformRole };
        }>('/api/v1/auth/me');
        if (active) {
          setUser({
            id: me.user.sub,
            tenantId: me.user.tenantId,
            role: me.user.role,
          });
        }
      } catch {
        if (active) setUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    async (params: { email: string; password: string; tenantCode: string }) => {
      const res = await apiFetch<{ accessToken: string; user: SessionUser }>(
        '/api/v1/auth/login',
        {
          method: 'POST',
          body: JSON.stringify(params),
        },
      );
      setAccessToken(res.accessToken);
      setUser(res.user);
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } finally {
      setAccessToken(null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
