import { api, ApiError, errorMessage, ErrorNote, formatRupees, istDayStart, usePublicConfig } from '@dilber/web-kit';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate } from 'react-router';
import { unlockAudio } from '../alert.ts';
import type { DriverBooking, DriverProfile, Earnings } from '../types.ts';
import { getTestLocation, setTestLocation as saveTestLocation, useOnline } from '../useOnline.ts';

export function HomeScreen() {
  const { t } = useTranslation();
  const cfg = usePublicConfig();
  const [testLocation, setTestLocationState] = useState(getTestLocation);
  const setTestLocation = (on: boolean) => {
    saveTestLocation(on);
    setTestLocationState(on);
  };
  const { controller, state } = useOnline(testLocation);
  const current = useQuery({ queryKey: ['driver', 'current'], queryFn: () => api<DriverBooking | null>('/driver/bookings/current') });
  const earnings = useQuery({ queryKey: ['driver', 'earnings'], queryFn: () => api<Earnings>('/driver/earnings') });
  const profile = useQuery({ queryKey: ['driver', 'profile'], queryFn: () => api<DriverProfile>('/driver/profile') });
  const [askedWhy, setAskedWhy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The server may still think we're online from an earlier page; this page isn't tracking, so sync it.
  useEffect(() => {
    if (profile.data?.online && !controller.state.online) void api('/driver/offline', { method: 'POST' }).catch(() => undefined);
  }, [profile.data?.online, controller]);

  if (current.data) return <Navigate to={`/job/${current.data.id}`} replace />;

  const toggle = async () => {
    setError(null);
    if (!state.online && !askedWhy && !testLocation) {
      setAskedWhy(true);
      return;
    }
    setBusy(true);
    try {
      if (state.online) await controller.goOffline();
      else {
        unlockAudio();
        await controller.goOnline();
      }
    } catch (e) {
      setError((e as { code?: string }).code === 'location_denied' ? t('errors.location_denied') : errorMessage(e instanceof ApiError ? e : null, t));
    } finally {
      setBusy(false);
    }
  };

  const since = istDayStart(Date.now());
  const today = (earnings.data?.entries ?? []).filter((e) => e.type !== 'payout' && e.createdAt >= since);
  const todayPaise = today.reduce((s, e) => s + e.amountPaise, 0);
  const trips = today.filter((e) => e.type === 'earning').length;

  return (
    <>
      {state.missedWhileHidden && (
        <div className="alert row">
          <span>{t('driver.missedBanner')}</span>
          <button className="btn btn-ghost btn-sm" onClick={() => controller.dismissMissed()}>{t('common.close')}</button>
        </div>
      )}
      <button
        onClick={() => void toggle()}
        disabled={busy}
        aria-pressed={state.online}
        style={{
          margin: '24px auto 8px', width: 180, height: 180, borderRadius: '50%', border: 0, cursor: 'pointer', fontWeight: 800, fontSize: 22,
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          background: state.online ? 'var(--green)' : 'var(--sand-deep)', color: state.online ? '#fff' : 'var(--ink)',
          boxShadow: state.online ? '0 0 0 12px rgba(47,125,79,.15), 0 0 0 26px rgba(47,125,79,.07)' : 'none',
        }}
      >
        {state.online ? t('driver.online') : t('driver.offline')}
        <small style={{ fontWeight: 500, fontSize: 12, marginTop: 4 }}>{state.online ? t('driver.tapOffline') : t('driver.tapOnline')}</small>
      </button>
      {state.online && <p className="center muted" style={{ fontSize: 13, margin: 0 }}>{t('driver.keepOpen')}</p>}
      {askedWhy && !state.online && (
        <div className="card stack">
          <p style={{ margin: 0 }}>{t('driver.locationWhy')}</p>
          <button className="btn btn-accent" disabled={busy} onClick={() => void toggle()}>{t('driver.allowLocation')}</button>
        </div>
      )}
      {cfg.data?.devTools && !state.online && (
        <label className="muted" style={{ fontSize: 13 }}>
          <input type="checkbox" checked={testLocation} onChange={(e) => setTestLocation(e.target.checked)} /> {t('driver.useTestLocation')}
        </label>
      )}
      <ErrorNote message={error} />
      <div className="card">
        <div className="lbl">{t('driver.today')}</div>
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <span className="big money">{formatRupees(todayPaise)}</span>
          <span className="muted" style={{ fontSize: 13 }}>{t('driver.trips', { count: trips })}</span>
        </div>
      </div>
      <div className="card row">
        <div><div className="lbl">{t('driver.owed')}</div><b className="money">{formatRupees(earnings.data?.balance.owedPaise ?? 0)}</b></div>
        <div style={{ textAlign: 'right' }}><div className="lbl">{t('driver.nextPayout')}</div><b>{t('driver.monday')}</b></div>
      </div>
    </>
  );
}
