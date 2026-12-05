import { api, ApiError, ConfirmDialog, errorMessage, ErrorNote, formatClock, formatRupees, OtpInput, Spinner, SUPPORT_PHONE, Timer } from '@dilber/web-kit';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { DropoutSheet } from '../components/DropoutSheet.tsx';
import type { DriverBooking, Earnings } from '../types.ts';
import { useOnline } from '../useOnline.ts';

const TRACKED = ['assigned', 'arriving', 'in_progress'];

export function JobScreen() {
  const { id = '' } = useParams();
  const { t } = useTranslation();
  const nav = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['booking', id], queryFn: () => api<DriverBooking>(`/bookings/${id}`), refetchInterval: 30_000 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [dropping, setDropping] = useState(false);
  const [ending, setEnding] = useState(false);
  const [earned, setEarned] = useState<number | null>(null);
  const { controller } = useOnline();
  const state = q.data?.state;

  // The server re-matches a booking whose driver goes silent, so location must keep flowing during the job,
  // including after a reload that lands straight on this screen.
  useEffect(() => {
    if (state && TRACKED.includes(state)) controller.ensureTracking().catch(() => setError(t('errors.location_denied')));
  }, [state, controller, t]);

  if (q.isPending) return <Spinner />;
  if (q.isError) return <ErrorNote message={errorMessage(q.error, t)} />;
  const b = q.data;

  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      const nb = await api<DriverBooking>(`/driver/bookings/${id}/${path}`, { method: 'POST', body });
      qc.setQueryData(['booking', id], nb);
      return nb;
    } finally {
      setBusy(false);
    }
  };
  const safe = (fn: () => Promise<unknown>) => fn().catch((e) => setError(errorMessage(e, t)));

  const start = (otp: string) =>
    act('start', { otp }).catch((e) => {
      if (e instanceof ApiError && e.code === 'wrong_otp') setOtpError(t('errors.wrong_otp', { triesLeft: e.extra.triesLeft ?? 0 }));
      else if (e instanceof ApiError && e.status === 429) setOtpError(t('driver.tooMany'));
      else setOtpError(errorMessage(e, t));
    });

  const end = () =>
    safe(async () => {
      await act('end');
      setEnding(false);
      const e = await api<Earnings>('/driver/earnings').catch(() => null);
      setEarned(e?.entries.find((x) => x.bookingId === id && x.type === 'earning')?.amountPaise ?? 0);
      void qc.invalidateQueries({ queryKey: ['driver'] });
    });

  if (earned !== null) {
    return (
      <Card>
        <h2>{t('driver.tripEnded')}</h2>
        <div className="lbl">{t('driver.earned')}</div>
        <div className="big money">{formatRupees(earned)}</div>
        <Link className="btn btn-accent" to="/">{t('driver.backHome')}</Link>
      </Card>
    );
  }

  const mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${b.pickup.lat},${b.pickup.lng}`;
  const callLink = b.customer?.phone ? (
    <a className="btn btn-ghost" href={`tel:${b.customer.phone}`}>📞 {t('driver.callCustomer')}</a>
  ) : null;
  const info = (
    <div className="card stack" style={{ gap: 4 }}>
      <div className="row"><span>{t('driver.customer')}</span><b>{b.customer?.name}</b></div>
      {b.car && <div className="row"><span>{t('driver.car')}</span><b>{b.car.model} · {b.car.regNo}</b></div>}
      <div className="row"><span>{t('driver.pickup')}</span><b style={{ textAlign: 'right' }}>{b.pickup.address}</b></div>
    </div>
  );

  let body: ReactNode;
  switch (b.state) {
    case 'assigned':
      body = (
        <>
          {info}
          <a className="btn btn-ghost" href={mapsUrl} target="_blank" rel="noreferrer">🗺 {t('driver.navigate')}</a>
          <p className="muted center" style={{ fontSize: 12, margin: 0 }}>{t('driver.keepOpenNav')}</p>
          {callLink}
          <button className="btn btn-accent" disabled={busy} onClick={() => void safe(() => act('arrived'))}>{t('driver.arrivedBtn')}</button>
          <button className="btn btn-ghost" disabled={busy} onClick={() => setDropping(true)}>{t('driver.cantMakeIt')}</button>
        </>
      );
      break;
    case 'arriving':
      body = (
        <>
          {info}
          <Card>
            <p className="center" style={{ margin: 0, fontWeight: 600 }}>{t('driver.enterCode')}</p>
            <OtpInput length={4} error={!!otpError} disabled={busy} onComplete={(c) => { setOtpError(null); void start(c); }} />
            {otpError && <p className="field-error center" role="alert">{otpError}{otpError === t('driver.tooMany') && <> · <a href={`tel:${SUPPORT_PHONE}`}>{SUPPORT_PHONE}</a></>}</p>}
          </Card>
          {callLink}
          <button className="btn btn-ghost" disabled={busy} onClick={() => setDropping(true)}>{t('driver.cantMakeIt')}</button>
        </>
      );
      break;
    case 'in_progress':
      body = (
        <>
          <div className="center">
            <div className="lbl">{t('driver.elapsed')}</div>
            <Timer since={b.startedAt!} />
            <div className="muted" style={{ fontSize: 13 }}>{t('driver.extraAfter', { time: formatClock(b.hoursBooked * 3600_000) })}</div>
          </div>
          {info}
          <div className="row">{callLink}<a className="btn btn-ghost" href={mapsUrl} target="_blank" rel="noreferrer">🗺 {t('common.map')}</a></div>
          <button className="btn btn-danger" disabled={busy} onClick={() => setEnding(true)}>{t('driver.endTrip')}</button>
        </>
      );
      break;
    case 'cancelled':
      body = (
        <Card>
          <h2>{t('driver.customerCancelled')}</h2>
          <Link className="btn btn-accent" to="/">{t('driver.backHome')}</Link>
        </Card>
      );
      break;
    default:
      body = (
        <Card>
          <h2>{t(`status.${b.state}`)}</h2>
          <Link className="btn btn-accent" to="/">{t('driver.backHome')}</Link>
        </Card>
      );
  }

  return (
    <>
      <h1>{b.state === 'in_progress' ? t('driver.onTrip') : t(`status.${b.state}`)}</h1>
      {body}
      <ErrorNote message={error} />
      <DropoutSheet
        open={dropping}
        busy={busy}
        onCancel={() => setDropping(false)}
        onSubmit={(reason) =>
          void safe(async () => {
            await act('dropout', { reason });
            setDropping(false);
            void qc.invalidateQueries({ queryKey: ['driver'] });
            nav('/', { replace: true });
          })
        }
      />
      <ConfirmDialog open={ending} title={t('driver.endTripTitle')} body={t('driver.endTripBody')} confirmLabel={t('driver.endTrip')} danger busy={busy} onConfirm={() => void end()} onCancel={() => setEnding(false)} />
    </>
  );
}

function Card({ children }: { children: ReactNode }) {
  return <div className="card stack">{children}</div>;
}
