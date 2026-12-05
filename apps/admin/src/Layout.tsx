import { api, ConnectionBanner, useAuth } from '@dilber/web-kit';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router';
import './admin.css';

export function Layout({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const pending = useQuery({ queryKey: ['admin', 'drivers', 'pending_approval'], queryFn: () => api<unknown[]>('/admin/drivers?status=pending_approval'), refetchInterval: 60_000 });
  const unpaid = useQuery({ queryKey: ['admin', 'unpaid'], queryFn: () => api<unknown[]>('/admin/unpaid-extra'), refetchInterval: 60_000 });
  const badge = (n?: number) => (n ? <span className="badge">{n}</span> : null);
  return (
    <div className="admin">
      <nav className="admin-side" aria-label="Main">
        <div className="wordmark">{t('admin.title')}</div>
        <NavLink to="/" end>{t('admin.navLive')}</NavLink>
        <NavLink to="/bookings">{t('admin.navBookings')}</NavLink>
        <NavLink to="/drivers">{t('admin.navDrivers')} {badge(pending.data?.length)}</NavLink>
        <NavLink to="/unpaid">{t('admin.navUnpaid')} {badge(unpaid.data?.length)}</NavLink>
        <NavLink to="/payments">{t('admin.navPayments')}</NavLink>
        <NavLink to="/payouts">{t('admin.navPayouts')}</NavLink>
        <NavLink to="/settings">{t('admin.navSettings')}</NavLink>
        <div className="foot">
          <div>{user?.email}</div>
          <button className="btn btn-ghost btn-sm" style={{ color: 'var(--sand)', marginTop: 8 }} onClick={() => void logout()}>{t('common.logout')}</button>
        </div>
      </nav>
      <main className="admin-main">
        <ConnectionBanner />
        {children}
      </main>
    </div>
  );
}
