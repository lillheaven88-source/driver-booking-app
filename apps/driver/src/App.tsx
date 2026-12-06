import { api, ConnectionBanner, DRIVER_APP_NAME, LoginScreen, RequireAuth, RoadIcon, Spinner, WalletIcon, useAuth, VerifyPhoneScreen } from '@dilber/web-kit';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router';
import { OnboardingScreen } from './screens/OnboardingScreen.tsx';
import { stopOnline } from './useOnline.ts';
import type { DriverProfile } from './types.ts';

/** Unapproved drivers can only see onboarding. */
function DriverGate({ children }: { children: ReactNode }) {
  const q = useQuery({ queryKey: ['driver', 'profile'], queryFn: () => api<DriverProfile>('/driver/profile') });
  const loc = useLocation();
  if (q.isPending) return <Spinner />;
  if (q.data && q.data.approvalStatus !== 'approved' && loc.pathname !== '/onboarding') return <Navigate to="/onboarding" replace />;
  return <>{children}</>;
}

function Shell({ children, nav = true }: { children: ReactNode; nav?: boolean }) {
  const { t } = useTranslation();
  const { logout, user } = useAuth();
  return (
    <div className="app">
      <ConnectionBanner />
      <header className="app-header">
        <span className="wordmark">Driven On Demand</span>
        <span className="row" style={{ gap: 8 }}>
          <span className="pill">{user?.name}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => void stopOnline().then(logout)}>{t('common.logout')}</button>
        </span>
      </header>
      <main className="app-main">{children}</main>
      {nav && (
        <nav className="bottom-nav">
          <NavLink to="/" end><RoadIcon />{t('driver.navHome')}</NavLink>
          <NavLink to="/earnings"><WalletIcon />{t('driver.navEarnings')}</NavLink>
        </nav>
      )}
    </div>
  );
}

const page = (el: ReactNode, nav = true) => (
  <RequireAuth needPhone>
    <DriverGate>
      <Shell nav={nav}>{el}</Shell>
    </DriverGate>
  </RequireAuth>
);

export function App({ routes = {}, overlay }: { routes?: Record<string, ReactNode>; overlay?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <>
      <Routes>
        <Route path="/login" element={<LoginScreen title={DRIVER_APP_NAME} subtitle={t('driver.tagline')} />} />
        <Route path="/verify-phone" element={<RequireAuth><VerifyPhoneScreen /></RequireAuth>} />
        <Route path="/onboarding" element={page(<OnboardingScreen />, false)} />
        {Object.entries(routes).map(([p, el]) => (
          <Route key={p} path={p} element={page(el)} />
        ))}
      </Routes>
      {overlay}
    </>
  );
}
