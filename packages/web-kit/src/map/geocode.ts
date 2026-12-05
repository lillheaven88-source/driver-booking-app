export type Place = { label: string; lat: number; lng: number };

const BASE = 'https://nominatim.openstreetmap.org';
// Bengaluru bounding box (left, top, right, bottom).
const VIEWBOX = '77.35,13.20,77.85,12.75';

/** Address search via OpenStreetMap Nominatim, limited to Bengaluru. Swappable for Google later. */
export async function geocode(query: string, signal?: AbortSignal): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 3) return [];
  const url = new URL(`${BASE}/search`);
  url.search = new URLSearchParams({ format: 'json', countrycodes: 'in', viewbox: VIEWBOX, bounded: '1', limit: '5', q }).toString();
  const res = await fetch(url.toString(), { signal, headers: { 'accept-language': 'en' } });
  if (!res.ok) return [];
  const rows = (await res.json()) as { display_name: string; lat: string; lon: string }[];
  return rows.map((r) => ({ label: r.display_name, lat: Number(r.lat), lng: Number(r.lon) }));
}

export async function reverseGeocode(lat: number, lng: number, signal?: AbortSignal): Promise<string> {
  const url = new URL(`${BASE}/reverse`);
  url.search = new URLSearchParams({ format: 'json', lat: String(lat), lon: String(lng), zoom: '17' }).toString();
  try {
    const res = await fetch(url.toString(), { signal, headers: { 'accept-language': 'en' } });
    if (!res.ok) return '';
    const r = (await res.json()) as { display_name?: string };
    return r.display_name ?? '';
  } catch {
    return '';
  }
}
