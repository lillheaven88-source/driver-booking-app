export type LatLng = { lat: number; lng: number };

export const BANGALORE_CENTER: LatLng = { lat: 12.9716, lng: 77.5946 };
export const SERVICE_RADIUS_KM = 40;

export function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const inBangalore = (p: LatLng) => haversineKm(p, BANGALORE_CENTER) <= SERVICE_RADIUS_KM;
