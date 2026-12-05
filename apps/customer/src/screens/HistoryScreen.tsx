import { api, EmptyState, formatIstDateTime, formatRupees, Spinner, StatusPill } from '@dilber/web-kit';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import type { Booking } from '../types.ts';

export function HistoryScreen() {
  const { t } = useTranslation();
  const q = useQuery({ queryKey: ['bookings'], queryFn: () => api<Booking[]>('/bookings') });
  return (
    <>
      <h1>{t('customer.historyTitle')}</h1>
      {q.isPending && <Spinner />}
      {q.data?.length === 0 && <EmptyState>{t('customer.noHistory')}</EmptyState>}
      {q.data?.map((b) => (
        <Link key={b.id} to={`/booking/${b.id}`} className="card row" style={{ textDecoration: 'none', color: 'inherit' }}>
          <div>
            <b>{formatIstDateTime(b.createdAt)}</b>
            <div className="muted" style={{ fontSize: 13 }}>{t('common.hours', { count: b.hoursBooked })} · {b.pickup.address}</div>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div className="money" style={{ fontWeight: 700 }}>{formatRupees(b.finalPaise ?? b.upfrontPaise)}</div>
            <StatusPill state={b.state} />
          </div>
        </Link>
      ))}
    </>
  );
}
