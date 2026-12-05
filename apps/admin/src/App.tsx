import { LoginScreen, RequireAuth } from '@dilber/web-kit';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Route, Routes } from 'react-router';
import { AlertsProvider } from './alerts.tsx';
import { Layout } from './Layout.tsx';

export function App({ routes }: { routes: Record<string, ReactNode> }) {
  const { t } = useTranslation();
  return (
    <AlertsProvider>
      <Routes>
        <Route path="/login" element={<LoginScreen title={t('admin.title')} />} />
        {Object.entries(routes).map(([p, el]) => (
          <Route key={p} path={p} element={<RequireAuth><Layout>{el}</Layout></RequireAuth>} />
        ))}
      </Routes>
    </AlertsProvider>
  );
}
