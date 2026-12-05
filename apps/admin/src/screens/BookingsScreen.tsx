import { BOOKING_STATES } from '@dilber/shared';
import { api, formatIstDateTime, formatRupees, Spinner, StatusPill } from '@dilber/web-kit';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { DataTable } from '../components/DataTable.tsx';
import { fromIstDate } from '../ist.ts';
import type { AdminBooking } from '../types.ts';

export function BookingsScreen() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [state, setState] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const qs = new URLSearchParams();
  if (state) qs.set('state', state);
  if (from) qs.set('from', String(fromIstDate(from)));
  if (to) qs.set('to', String(fromIstDate(to) + 86_400_000));
  const q = useQuery({ queryKey: ['admin', 'bookings', state, from, to], queryFn: () => api<AdminBooking[]>(`/admin/bookings${qs.size ? `?${qs}` : ''}`) });

  return (
    <>
      <h1>{t('admin.navBookings')}</h1>
      <div className="toolbar">
        <div className="field">
          <label htmlFor="f-state" className="lbl">{t('admin.state')}</label>
          <select id="f-state" className="input" value={state} onChange={(e) => setState(e.target.value)}>
            <option value="">{t('admin.all')}</option>
            {BOOKING_STATES.map((s) => <option key={s} value={s}>{t(`status.${s}`)}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="f-from" className="lbl">{t('admin.from')}</label><input id="f-from" type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
        <div className="field"><label htmlFor="f-to" className="lbl">{t('admin.to')}</label><input id="f-to" type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
      </div>
      {q.isPending ? <Spinner /> : (
        <DataTable
          rows={q.data ?? []}
          empty={t('admin.noBookings')}
          onRowClick={(b) => nav(`/bookings/${b.id}`)}
          columns={[
            { key: 'created', header: t('admin.created'), render: (b) => formatIstDateTime(b.createdAt) },
            { key: 'customer', header: t('admin.customer'), render: (b) => b.customer?.name ?? '—' },
            { key: 'driver', header: t('admin.driver'), render: (b) => b.driver?.name ?? '—' },
            { key: 'pickup', header: t('admin.pickup'), render: (b) => b.pickup.address },
            { key: 'hours', header: t('admin.hours'), render: (b) => b.hoursBooked },
            { key: 'amount', header: t('admin.amount'), render: (b) => formatRupees(b.finalPaise ?? b.upfrontPaise) },
            { key: 'state', header: t('admin.state'), render: (b) => <StatusPill state={b.state} /> },
          ]}
        />
      )}
    </>
  );
}
