import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, useLocation } from 'react-router';
import { api, ApiError } from './api.ts';

export type AppRole = 'customer' | 'driver' | 'admin';

export type User = {
  id: string;
  role: AppRole;
  email: string;
  name: string;
  photoUrl: string | null;
  phone: string | null;
  phoneVerified: boolean;
  status: 'active' | 'suspended';
};

type AuthValue = {
  role: AppRole;
  user: User | null;
  loading: boolean;
  loginWithGoogle(idToken: string): Promise<void>;
  devLogin(email: string): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

async function fetchMe(): Promise<User | null> {
  try {
    return (await api<{ user: User }>('/me')).user;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null;
    throw e;
  }
}

export function AuthProvider({ role, children }: { role: AppRole; children: ReactNode }) {
  const qc = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: fetchMe, staleTime: 60_000 });

  const setUser = useCallback((u: User | null) => qc.setQueryData(['me'], u), [qc]);

  const value = useMemo<AuthValue>(
    () => ({
      role,
      user: me.data ?? null,
      loading: me.isPending,
      async loginWithGoogle(idToken) {
        // Admins come from the server allowlist; their Google login asks for the customer role.
        const r = await api<{ user: User }>('/auth/google', {
          method: 'POST',
          body: { idToken, role: role === 'admin' ? 'customer' : role },
        });
        setUser(r.user);
      },
      async devLogin(email) {
        const r = await api<{ user: User }>('/auth/dev-login', { method: 'POST', body: { email, role } });
        setUser(r.user);
      },
      async logout() {
        await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
        qc.clear();
        setUser(null);
      },
      async refresh() {
        await qc.invalidateQueries({ queryKey: ['me'] });
      },
    }),
    [role, me.data, me.isPending, qc, setUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

export function RequireAuth({ children, needPhone = false }: { children: ReactNode; needPhone?: boolean }) {
  const { user, loading, role, logout } = useAuth();
  const { t } = useTranslation();
  const loc = useLocation();
  if (loading) return <div className="spinner" aria-label={t('common.loading')} />;
  if (!user) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (user.role !== role) {
    return (
      <div className="app">
        <main className="app-main" style={{ justifyContent: 'center' }}>
          <p className="alert">{t('common.wrongRole', { role: user.role })}</p>
          <button className="btn btn-ghost" onClick={() => void logout()}>
            {t('common.logout')}
          </button>
        </main>
      </div>
    );
  }
  if (needPhone && !user.phoneVerified) return <Navigate to="/verify-phone" replace />;
  return <>{children}</>;
}
