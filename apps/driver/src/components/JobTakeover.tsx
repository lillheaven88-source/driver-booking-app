import { api, errorMessage, formatRupees, useNow, useSocket, useSocketEvent } from '@dilber/web-kit';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { startRing, stopRing } from '../alert.ts';
import type { Offer } from '../types.ts';

type Closed = { message: string } | null;

export function JobTakeover() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { connected } = useSocket();
  const [offer, setOffer] = useState<Offer | null>(null);
  const [closed, setClosed] = useState<Closed>(null);
  const [busy, setBusy] = useState(false);
  const now = useNow(250, Date.now);
  const offerRef = useRef<Offer | null>(null);
  offerRef.current = offer;

  // Pick up a pending offer on mount and after reconnects (sockets are only a hint).
  useEffect(() => {
    api<Offer[]>('/driver/offers')
      .then((list) => {
        const cur = offerRef.current;
        if (cur && !list.some((o) => o.bookingId === cur.bookingId)) {
          // Withdrawn while we were disconnected.
          setOffer(null);
          setClosed({ message: t('driver.jobTaken') });
        }
        const newest = list.sort((a, b) => b.expiresAt - a.expiresAt)[0];
        if (newest && newest.expiresAt > Date.now()) setOffer(newest);
      })
      .catch(() => undefined);
  }, [connected]); // eslint-disable-line react-hooks/exhaustive-deps

  useSocketEvent<Offer>('offer:new', (o) => {
    setClosed(null);
    setOffer(o);
  });
  useSocketEvent<{ bookingId: string }>('offer:withdrawn', (p) => {
    if (offerRef.current?.bookingId === p.bookingId && !busy) {
      setOffer(null);
      setClosed({ message: t('driver.jobTaken') });
    }
  });

  const expired = offer != null && now >= offer.expiresAt;
  useEffect(() => {
    if (expired) {
      setOffer(null);
      setClosed({ message: t('driver.jobMissed') });
    }
  }, [expired, t]);

  useEffect(() => {
    if (offer) startRing();
    else stopRing();
    return () => stopRing();
  }, [offer]);

  useEffect(() => {
    if (!closed) return;
    const id = setTimeout(() => setClosed(null), 4000);
    return () => clearTimeout(id);
  }, [closed]);

  const accept = async () => {
    if (!offer) return;
    setBusy(true);
    try {
      await api(`/driver/offers/${offer.bookingId}/accept`, { method: 'POST' });
      const id = offer.bookingId;
      setOffer(null);
      nav(`/job/${id}`);
    } catch (e) {
      setOffer(null);
      setClosed({ message: errorMessage(e, t) });
    } finally {
      setBusy(false);
    }
  };

  const skip = async () => {
    if (!offer) return;
    const id = offer.bookingId;
    setOffer(null);
    await api(`/driver/offers/${id}/decline`, { method: 'POST' }).catch(() => undefined);
  };

  if (offer) {
    const secs = Math.max(0, Math.ceil((offer.expiresAt - now) / 1000));
    return (
      <div role="dialog" aria-modal="true" aria-labelledby="job-title" style={{ position: 'fixed', inset: 0, zIndex: 2000, background: 'var(--terracotta)', color: '#fff', display: 'flex', flexDirection: 'column', padding: 20 }}>
        <div className="row">
          <h1 id="job-title" className="wordmark" style={{ color: '#fff', margin: 0 }}>{t('driver.newJob')}</h1>
          <span className="pill" style={{ background: 'rgba(255,255,255,.2)', color: '#fff' }}>🔔</span>
        </div>
        <div style={{ margin: '24px auto 6px', width: 110, height: 110, borderRadius: '50%', border: '8px solid rgba(255,255,255,.25)', borderTopColor: '#ffd28a', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 34, fontWeight: 800 }}>{secs}</div>
        <p className="center" style={{ margin: 0, opacity: 0.85 }}>{t('driver.secondsToAccept')}</p>
        <div style={{ padding: '18px 4px' }}>
          <div className="lbl" style={{ color: '#fff' }}>{t('driver.youEarn')}</div>
          <div className="big money" style={{ fontSize: 44 }}>{formatRupees(offer.estimatedEarningPaise)}</div>
          <div className="row"><span>{t('driver.pickup')}</span><b>{t('driver.pickupKm', { address: offer.pickup.address, km: offer.distanceKm })}</b></div>
          <div className="row"><span>{t('driver.duration')}</span><b>{t('common.hours', { count: offer.hours })}</b></div>
          <div className="row"><span>{t('driver.car')}</span><b>{t(`customer.${offer.transmission}`)}</b></div>
        </div>
        <div className="stack" style={{ marginTop: 'auto' }}>
          <button className="btn btn-accent" style={{ minHeight: 60, fontSize: 20 }} disabled={busy || expired} onClick={() => void accept()}>{t('driver.accept')}</button>
          <button className="btn btn-ghost" style={{ color: '#fff', borderColor: 'rgba(255,255,255,.5)' }} disabled={busy} onClick={() => void skip()}>{t('driver.skip')}</button>
        </div>
      </div>
    );
  }
  if (closed) {
    return (
      <div role="status" className="card" style={{ position: 'fixed', left: 16, right: 16, bottom: 72, zIndex: 1500, textAlign: 'center', fontWeight: 700 }}>
        {closed.message}
      </div>
    );
  }
  return null;
}
