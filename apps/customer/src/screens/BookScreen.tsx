import { estimateUpfront, type BookingState, type PricingSettings } from '@dilber/shared';
import { api, errorMessage, ErrorNote, formatRupees, Spinner, Stepper, useAuth } from '@dilber/web-kit';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, useNavigate } from 'react-router';
import { MG_ROAD, PickupPicker, type Pickup } from '../components/PickupPicker.tsx';
import { payOrder } from '../payments.ts';
import type { Car, OrderInfo } from '../types.ts';

const OPEN_STATES: BookingState[] = ['pending_payment', 'requested', 'assigned', 'arriving', 'in_progress', 'awaiting_payment'];
const MAX_HOURS = 12;
const START_OFFSET_MS = 30 * 60_000;

type PublicSettings = Pick<PricingSettings, 'hourlyRatePaise' | 'nightSurchargePerHourPaise' | 'nightStartHour' | 'nightEndHour' | 'minHours'>;

export function BookScreen() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { user } = useAuth();
  const bookings = useQuery({ queryKey: ['bookings'], queryFn: () => api<{ id: string; state: BookingState }[]>('/bookings') });
  const cars = useQuery({ queryKey: ['cars'], queryFn: () => api<Car[]>('/cars') });
  const settings = useQuery({ queryKey: ['settings-public'], queryFn: () => api<PublicSettings>('/settings/public') });
  const [pickup, setPickup] = useState<Pickup>({ ...MG_ROAD, address: 'MG Road, Bengaluru' });
  const [carId, setCarId] = useState<string>('');
  const [hours, setHours] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!carId && cars.data?.[0]) setCarId(cars.data[0].id);
  }, [cars.data, carId]);
  useEffect(() => {
    if (hours === null && settings.data) setHours(settings.data.minHours);
  }, [settings.data, hours]);

  const open = bookings.data?.find((b) => OPEN_STATES.includes(b.state));
  if (open) return <Navigate to={`/booking/${open.id}`} replace />;
  if (bookings.isPending || cars.isPending || settings.isPending || hours === null) return <Spinner />;
  const s = settings.data!;
  const price = estimateUpfront(hours, Date.now() + START_OFFSET_MS, { ...s, commissionPct: 0 });

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ booking: { id: string }; order: OrderInfo }>('/bookings', {
        method: 'POST',
        body: { carId, lat: pickup.lat, lng: pickup.lng, address: pickup.address || 'Pinned location', hours },
      });
      await payOrder(r.order, { name: user?.name ?? '', email: user?.email ?? '', phone: user?.phone ?? null }).catch(() => undefined);
      nav(`/booking/${r.booking.id}`);
    } catch (e) {
      setError(errorMessage(e, t));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <PickupPicker value={pickup} onChange={setPickup} />
      <div className="sheet stack" style={{ margin: '0 -16px', borderRadius: 'var(--radius-sheet)' }}>
        <div className="row">
          <div className="field" style={{ flex: 1 }}>
            <span className="lbl">{t('customer.yourCar')}</span>
            {cars.data!.length ? (
              <select className="input" aria-label={t('customer.yourCar')} value={carId} onChange={(e) => setCarId(e.target.value)}>
                {cars.data!.map((c) => (
                  <option key={c.id} value={c.id}>{c.make} {c.model} · {t(`customer.${c.transmission}`)}</option>
                ))}
              </select>
            ) : (
              <Link to="/cars" className="btn btn-ghost">{t('customer.addYourCar')}</Link>
            )}
          </div>
        </div>
        <div className="row">
          <span className="lbl">{t('customer.hours')}</span>
          <Stepper value={hours} min={s.minHours} max={MAX_HOURS} onChange={setHours} suffix="h" />
        </div>
        <div className="row">
          <span className="lbl">{t('customer.payNow')}</span>
          <span className="big money">{formatRupees(price.totalPaise)}</span>
        </div>
        {price.nightBlocks > 0 && <span className="muted" style={{ fontSize: 13 }}>{t('customer.nightIncluded')}</span>}
        <ErrorNote message={error} />
        <button className="btn btn-accent" disabled={busy || !carId} onClick={() => void submit()}>{t('customer.findDriver')}</button>
        {!cars.data!.length && <span className="muted center" style={{ fontSize: 14 }}>{t('customer.needCarFirst')}</span>}
        <span className="muted center" style={{ fontSize: 12 }}>{t('customer.reassure')}</span>
      </div>
    </>
  );
}
