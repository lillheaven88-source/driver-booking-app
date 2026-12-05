import { api, ConfirmDialog, errorMessage, ErrorNote, formatDuration, formatRupees, MapView, OtpTiles, Spinner, Timer, useAuth, useNow, useSocketEvent, type MapMarker } from '@dilber/web-kit';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { DriverCard } from '../components/DriverCard.tsx';
import { billedMs, liveExtra } from '../extra.ts';
import { payOrder } from '../payments.ts';
import type { Booking, OrderInfo } from '../types.ts';

export function BookingScreen() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const qc = useQueryClient();
  const { user } = useAuth();
  const q = useQuery({ queryKey: ['booking', id], queryFn: () => api<Booking>(`/bookings/${id}`), refetchInterval: 30_000 });
  const [driverPos, setDriverPos] = useState<{ lat: number; lng: number } | null>(null);
  const [confirm, setConfirm] = useState<null | 'cancel' | 'end'>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useSocketEvent<{ bookingId: string; lat: number; lng: number }>('driver:location', (p) => {
    if (p.bookingId === id) setDriverPos({ lat: p.lat, lng: p.lng });
  });

  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorNote message={errorMessage(q.error, t)} />;
  const b = q.data;
  const payCtx = { name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? null };

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['booking', id] });
      await qc.invalidateQueries({ queryKey: ['bookings'] });
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
      setConfirm(null);
    }
  };
  const cancel = () => run(() => api(`/bookings/${id}/cancel`, { method: 'POST' }));
  const end = () => run(() => api(`/bookings/${id}/end`, { method: 'POST' }));
  const payNow = () => run(async () => payOrder(await api<OrderInfo>(`/bookings/${id}/pay`), payCtx));
  const payExtra = () => run(async () => payOrder(await api<OrderInfo>(`/bookings/${id}/pay-extra`, { method: 'POST' }), payCtx));

  const paid = b.state !== 'pending_payment';
  const cancelBtn = (
    <button className="btn btn-ghost" disabled={busy} onClick={() => setConfirm('cancel')}>{t('customer.cancelBooking')}</button>
  );

  let body: ReactNode;
  switch (b.state) {
    case 'pending_payment':
      body = (
        <Panel>
          <h2>{t('customer.paymentPending')}</h2>
          <p className="muted">{t('customer.paymentPendingHint')}</p>
          <button className="btn btn-accent" disabled={busy} onClick={() => void payNow()}>{t('customer.payNowBtn')} · {formatRupees(b.upfrontPaise)}</button>
          {cancelBtn}
        </Panel>
      );
      break;
    case 'requested':
      body = (
        <>
          <div className="pulse-wrap center" style={{ padding: '40px 0 10px' }}>
            <div style={{ margin: '0 auto', width: 120, height: 120, borderRadius: '50%', background: 'var(--marigold)', boxShadow: '0 0 0 16px rgba(226,155,45,.25), 0 0 0 34px rgba(226,155,45,.12)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 40 }} aria-hidden="true">🚗</div>
            <h2 style={{ marginTop: 36 }}>{t('customer.finding')}</h2>
            <p className="muted">{t('customer.findingHint', { address: b.pickup.address })}</p>
          </div>
          <Panel>
            <div className="row"><span>{t('common.hours', { count: b.hoursBooked })} · {b.car?.model}</span><b className="money">{formatRupees(b.upfrontPaise)}</b></div>
            {cancelBtn}
          </Panel>
        </>
      );
      break;
    case 'assigned':
    case 'arriving': {
      const markers: MapMarker[] = [{ id: 'pickup', kind: 'pickup', lat: b.pickup.lat, lng: b.pickup.lng }];
      if (driverPos) markers.push({ id: 'driver', kind: 'driver-busy', ...driverPos });
      body = (
        <>
          <MapView center={b.pickup} markers={markers} fitToMarkers />
          <Panel>
            {b.driver && <DriverCard bookingId={b.id} driver={b.driver} />}
            <p className="lbl center" style={{ margin: '8px 0 0' }}>
              {b.state === 'arriving' ? t('customer.arrived', { name: b.driver?.name }) : t('customer.shareCode', { name: b.driver?.name })}
            </p>
            <OtpTiles code={b.otp} />
            {cancelBtn}
          </Panel>
        </>
      );
      break;
    }
    case 'in_progress':
      body = <InProgress b={b} busy={busy} onEnd={() => setConfirm('end')} />;
      break;
    case 'awaiting_payment':
      body = (
        <Panel>
          <h2>{t('customer.tripDone')}</h2>
          <Summary b={b} />
          <div className="row" style={{ fontSize: 17 }}><span>{t('customer.extraDue')}</span><b className="money" style={{ color: 'var(--terracotta)' }}>{formatRupees(b.extraDuePaise)}</b></div>
          <button className="btn btn-accent" disabled={busy} onClick={() => void payExtra()}>{t('customer.payExtra', { amount: formatRupees(b.extraDuePaise) })}</button>
          <p className="muted center" style={{ fontSize: 12 }}>{t('customer.payExtraHint')}</p>
        </Panel>
      );
      break;
    case 'completed':
      body = (
        <Panel>
          <h2>{t('customer.completed')}</h2>
          <Summary b={b} />
          <Link className="btn btn-accent" to="/">{t('customer.bookAgain')}</Link>
        </Panel>
      );
      break;
    case 'unmatched':
      body = (
        <Panel>
          <h2>{t('customer.unmatched')}</h2>
          <p>{t('customer.refunded', { amount: formatRupees(b.upfrontPaise) })}</p>
          <Link className="btn btn-accent" to="/">{t('customer.bookAgain')}</Link>
        </Panel>
      );
      break;
    case 'cancelled':
      body = (
        <Panel>
          <h2>{t('customer.cancelled')}</h2>
          <p className="muted">{t('customer.cancelledRefund')}</p>
          <Link className="btn btn-accent" to="/">{t('customer.bookAgain')}</Link>
        </Panel>
      );
      break;
  }

  return (
    <>
      {body}
      <ErrorNote message={error} />
      <ConfirmDialog
        open={confirm === 'cancel'}
        title={t('customer.cancelTitle')}
        body={paid ? t('customer.cancelBodyRefund', { amount: formatRupees(b.upfrontPaise) }) : t('customer.cancelBodyNoRefund')}
        confirmLabel={t('customer.cancelBooking')}
        danger
        busy={busy}
        onConfirm={() => void cancel()}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'end'}
        title={t('customer.endTripTitle')}
        body={t('customer.endTripBody')}
        confirmLabel={t('customer.endTrip')}
        busy={busy}
        onConfirm={() => void end()}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return <div className="sheet stack" style={{ margin: '0 -16px', borderRadius: 'var(--radius-sheet)' }}>{children}</div>;
}

function InProgress({ b, busy, onEnd }: { b: Booking; busy: boolean; onEnd: () => void }) {
  const { t } = useTranslation();
  const now = useNow(1000, Date.now);
  const { overMs, extraPaise } = liveExtra(b, now);
  return (
    <>
      <div className="center" style={{ marginTop: 24 }}>
        <div className="lbl">{t('customer.elapsed')} · {t('customer.bookedFor', { hours: b.hoursBooked })}</div>
        <Timer since={b.startedAt!} />
        {overMs > 0 && (
          <div className="card" style={{ background: 'var(--sand)', marginTop: 8 }}>
            {t('customer.overBy', { min: Math.floor(overMs / 60_000), amount: formatRupees(extraPaise) })}
          </div>
        )}
      </div>
      <Panel>
        {b.driver && <DriverCard bookingId={b.id} driver={b.driver} subtitle={`${b.car?.make ?? ''} ${b.car?.model ?? ''}`.trim()} />}
        <button className="btn btn-ghost" disabled={busy} onClick={onEnd}>{t('customer.endTrip')}</button>
      </Panel>
    </>
  );
}

function Summary({ b }: { b: Booking }) {
  const { t } = useTranslation();
  const driven = b.startedAt != null && b.endedAt != null ? b.endedAt - b.startedAt : 0;
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row"><span>{t('customer.timeDriven')}</span><b>{formatDuration(driven)}</b></div>
      <div className="row"><span>{t('customer.billed')}</span><b>{formatDuration(billedMs(b))}</b></div>
      <div className="row"><span>{t('customer.paidUpfront')}</span><b className="money">{formatRupees(b.upfrontPaise)}</b></div>
    </div>
  );
}

