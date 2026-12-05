import { api, formatRupees, istDayStart, MapView, StatusPill, useSocketEvent, type MapMarker } from '@dilber/web-kit';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import { useAlerts, useAlertText } from '../alerts.tsx';
import { LIVE_STATES, type AdminBooking, type OnlineDriver, type Payment } from '../types.ts';

const CENTER = { lat: 12.9716, lng: 77.5946 };

export function LiveScreen() {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const nav = useNavigate();
  const { alerts, dismiss } = useAlerts();
  const alertText = useAlertText();
  const dayStart = istDayStart(Date.now());

  const drivers = useQuery({ queryKey: ['admin', 'online'], queryFn: () => api<OnlineDriver[]>('/admin/drivers/online'), refetchInterval: 30_000 });
  const bookings = useQuery({ queryKey: ['admin', 'bookings', 'all'], queryFn: () => api<AdminBooking[]>('/admin/bookings'), refetchInterval: 30_000 });
  const payments = useQuery({ queryKey: ['admin', 'payments', 'today'], queryFn: () => api<Payment[]>(`/admin/payments?from=${dayStart}&to=${dayStart + 86_400_000}`), refetchInterval: 60_000 });

  useSocketEvent<{ driverId: string; lat: number; lng: number }>('driver:presence', (p) => {
    qc.setQueryData<OnlineDriver[]>(['admin', 'online'], (cur) => {
      if (!cur) return cur;
      if (!cur.some((d) => d.id === p.driverId)) {
        void qc.invalidateQueries({ queryKey: ['admin', 'online'] });
        return cur;
      }
      return cur.map((d) => (d.id === p.driverId ? { ...d, lat: p.lat, lng: p.lng, lastSeenAt: Date.now() } : d));
    });
  });
  useSocketEvent<AdminBooking>('booking:update', (b) => {
    qc.setQueryData<AdminBooking[]>(['admin', 'bookings', 'all'], (cur) => {
      if (!cur) return cur;
      return cur.some((x) => x.id === b.id) ? cur.map((x) => (x.id === b.id ? { ...x, ...b } : x)) : [b, ...cur];
    });
    void qc.invalidateQueries({ queryKey: ['admin', 'online'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'unpaid'] });
    void qc.invalidateQueries({ queryKey: ['admin', 'payments'] });
  });

  const live = (bookings.data ?? []).filter((b) => LIVE_STATES.includes(b.state));
  const online = drivers.data ?? [];
  const revenue = (payments.data ?? []).filter((p) => p.status === 'captured').reduce((s, p) => s + p.amountPaise, 0);
  const markers: MapMarker[] = [
    ...online.filter((d) => d.lat != null && d.lng != null).map((d) => ({ id: d.id, lat: d.lat!, lng: d.lng!, kind: d.bookingState ? ('driver-busy' as const) : ('driver-free' as const), title: d.name })),
    ...live.filter((b) => b.state === 'requested').map((b) => ({ id: b.id, lat: b.pickup.lat, lng: b.pickup.lng, kind: 'waiting' as const, title: b.customer?.name ?? '' })),
  ];

  return (
    <div className="live">
      <div>
        <div className="stats">
          <div className="stat"><span className="lbl">{t('admin.statOnline')}</span><b>{online.length}</b></div>
          <div className="stat"><span className="lbl">{t('admin.statFinding')}</span><b>{live.filter((b) => b.state === 'requested').length}</b></div>
          <div className="stat"><span className="lbl">{t('admin.statOnTrip')}</span><b>{live.filter((b) => b.state === 'in_progress').length}</b></div>
          <div className="stat"><span className="lbl">{t('admin.statRevenue')}</span><b className="money">{formatRupees(revenue)}</b></div>
        </div>
        <MapView center={CENTER} zoom={12} markers={markers} style={{ height: 'calc(100vh - 210px)', minHeight: 360, borderRadius: 14 }} />
        <div className="legend">
          <span><i style={{ background: 'var(--green)' }} />{t('admin.legendFree')}</span>
          <span><i style={{ background: 'var(--blue)' }} />{t('admin.legendBusy')}</span>
          <span><i style={{ background: 'var(--marigold)' }} />{t('admin.legendWaiting')}</span>
        </div>
      </div>
      <aside>
        <h3 className="lbl">{t('admin.attention')}</h3>
        {alerts.length === 0 && <p className="muted">{t('admin.noAlerts')}</p>}
        {alerts.map((a) => (
          <div key={a.id} className="alert" style={{ marginBottom: 8 }}>
            <div>{alertText(a)}</div>
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
              {typeof a.payload.bookingId === 'string' && <Link to={`/bookings/${a.payload.bookingId}`}>{t('admin.open')}</Link>}
              <button className="btn btn-ghost btn-sm" onClick={() => dismiss(a.id)}>{t('admin.dismiss')}</button>
            </div>
          </div>
        ))}
        <h3 className="lbl" style={{ marginTop: 18 }}>{t('admin.liveBookings')}</h3>
        {live.length === 0 && <p className="muted">{t('admin.noLive')}</p>}
        {live.map((b) => (
          <div key={b.id} className="card" style={{ marginBottom: 8, cursor: 'pointer' }} onClick={() => nav(`/bookings/${b.id}`)}>
            <div className="row">
              <span><b>{b.customer?.name}</b> · {b.pickup.address}</span>
              <StatusPill state={b.state} />
            </div>
            <div className="muted" style={{ fontSize: 12 }}>
              {t('common.hours', { count: b.hoursBooked })} · {formatRupees(b.upfrontPaise)}{b.driver ? ` · ${b.driver.name}` : ''}
            </div>
          </div>
        ))}
      </aside>
    </div>
  );
}
