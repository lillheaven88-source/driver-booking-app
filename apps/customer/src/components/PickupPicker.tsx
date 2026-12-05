import { geocode, MapView, reverseGeocode, type Place } from '@dilber/web-kit';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export type Pickup = { lat: number; lng: number; address: string };
export const MG_ROAD = { lat: 12.9756, lng: 77.6066 };

export function PickupPicker({ value, onChange }: { value: Pickup; onChange: (p: Pickup) => void }) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Place[]>([]);
  const valueRef = useRef(value);
  valueRef.current = value;

  // Debounced address search.
  useEffect(() => {
    if (query.trim().length < 3) {
      setResults([]);
      return;
    }
    const ctl = new AbortController();
    const id = setTimeout(() => {
      geocode(query, ctl.signal).then(setResults).catch(() => setResults([]));
    }, 400);
    return () => {
      clearTimeout(id);
      ctl.abort();
    };
  }, [query]);

  const moveTo = async (lat: number, lng: number, address?: string) => {
    onChange({ lat, lng, address: address ?? valueRef.current.address });
    if (!address) {
      const a = await reverseGeocode(lat, lng);
      if (a) onChange({ lat, lng, address: a });
    }
  };

  const useMyLocation = () => {
    navigator.geolocation?.getCurrentPosition((p) => void moveTo(p.coords.latitude, p.coords.longitude), () => undefined, { enableHighAccuracy: true, timeout: 10_000 });
  };

  return (
    <div className="stack" style={{ gap: 8 }}>
      <MapView center={value} zoom={15} draggablePin={{ lat: value.lat, lng: value.lng, onMove: (p) => void moveTo(p.lat, p.lng) }} followCenter />
      <div className="field" style={{ position: 'relative' }}>
        <label className="lbl" htmlFor="pickup-search">{t('customer.pickup')}</label>
        <input id="pickup-search" className="input" placeholder={t('customer.searchAddress')} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />
        {results.length > 0 && (
          <ul className="card" role="listbox" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 500, listStyle: 'none', margin: '4px 0 0', padding: 4 }}>
            {results.map((r) => (
              <li key={`${r.lat},${r.lng}`}>
                <button type="button" className="btn btn-ghost" style={{ justifyContent: 'flex-start', border: 0, fontWeight: 500, fontSize: 14, textAlign: 'left' }}
                  onClick={() => { setQuery(''); setResults([]); void moveTo(r.lat, r.lng, r.label); }}>
                  {r.label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="row">
        <span style={{ fontWeight: 600 }}>{value.address || '…'}</span>
        <button type="button" className="btn btn-ghost btn-sm" onClick={useMyLocation}>{t('customer.useMyLocation')}</button>
      </div>
    </div>
  );
}
