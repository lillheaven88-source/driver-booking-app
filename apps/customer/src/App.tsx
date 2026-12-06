import { CarIcon, ClockIcon, ConnectionBanner, LoginScreen, SteeringIcon, RequireAuth, useAuth, VerifyPhoneScreen } from '@dilber/web-kit';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink, Route, Routes } from 'react-router';
import { CarsScreen } from './screens/CarsScreen.tsx';

function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { logout } = useAuth();
  return (
    <div className="app">
      <ConnectionBanner />
      <header className="app-header">
        <span className="wordmark">Driven On Demand</span>
        <button className="btn btn-ghost btn-sm" onClick={() => void logout()}>{t('common.logout')}</button>
      </header>
      <main className="app-main">{children}</main>
      <nav className="bottom-nav">
        <NavLink to="/" end><SteeringIcon />{t('customer.navBook')}</NavLink>
        <NavLink to="/history"><ClockIcon />{t('customer.navHistory')}</NavLink>
        <NavLink to="/cars"><CarIcon />{t('customer.navCars')}</NavLink>
      </nav>
    </div>
  );
}

const page = (el: ReactNode) => (
  <RequireAuth needPhone>
    <Shell>{el}</Shell>
  </RequireAuth>
);

export function App({ routes = {} }: { routes?: Record<string, ReactNode> }) {
  const { t } = useTranslation();
  return (
    <Routes>
      <Route path="/login" element={<LoginScreen subtitle={t('customer.tagline')} />} />
      <Route path="/verify-phone" element={<RequireAuth><VerifyPhoneScreen /></RequireAuth>} />
      <Route path="/cars" element={page(<CarsScreen />)} />
      {Object.entries(routes).map(([p, el]) => (
        <Route key={p} path={p} element={page(el)} />
      ))}
    </Routes>
  );
}
