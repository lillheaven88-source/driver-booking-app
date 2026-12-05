import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Person } from '../types.ts';

export function DriverCard({ bookingId, driver, subtitle }: { bookingId: string; driver: Person; subtitle?: string }) {
  const { t } = useTranslation();
  const [photoOk, setPhotoOk] = useState(true);
  const initials = driver.name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  return (
    <div className="row">
      <div className="row" style={{ justifyContent: 'flex-start' }}>
        {photoOk ? (
          <img src={`/api/bookings/${bookingId}/driver-photo`} alt="" width={48} height={48} style={{ borderRadius: '50%', objectFit: 'cover', background: 'var(--sand-deep)' }} onError={() => setPhotoOk(false)} />
        ) : (
          <span aria-hidden="true" style={{ width: 48, height: 48, borderRadius: '50%', background: 'var(--sand-deep)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800 }}>{initials}</span>
        )}
        <div>
          <b>{driver.name}</b>
          <div className="muted" style={{ fontSize: 13 }}>{subtitle ?? t('customer.verifiedDriver')}</div>
        </div>
      </div>
      {driver.phone && <a className="btn btn-ghost btn-sm" href={`tel:${driver.phone}`}>📞 {t('common.call')}</a>}
    </div>
  );
}
