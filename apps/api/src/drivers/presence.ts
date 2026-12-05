import type { Deps } from '../app.ts';
import { forbidden } from '../lib/errors.ts';
import { getProfileRow } from './profile.ts';

export function setOnline(deps: Deps, driverId: string, online: boolean, at?: { lat: number; lng: number }) {
  const p = getProfileRow(deps.db, driverId);
  if (!p) throw forbidden();
  if (online && p.approval_status !== 'approved') throw forbidden('not_approved');
  if (online && at) {
    deps.db
      .prepare('UPDATE driver_profiles SET online = 1, last_lat = ?, last_lng = ?, last_seen_at = ? WHERE user_id = ?')
      .run(at.lat, at.lng, deps.clock.now(), driverId);
  } else {
    deps.db.prepare('UPDATE driver_profiles SET online = ? WHERE user_id = ?').run(online ? 1 : 0, driverId);
  }
}

/** Records a location ping; forwards it to the customer of the driver's active booking. */
export function updateLocation(deps: Deps, driverId: string, lat: number, lng: number) {
  deps.db
    .prepare('UPDATE driver_profiles SET last_lat = ?, last_lng = ?, last_seen_at = ? WHERE user_id = ?')
    .run(lat, lng, deps.clock.now(), driverId);
  deps.notifier.driverPresence(driverId, lat, lng);
  const b = deps.db
    .prepare("SELECT id FROM bookings WHERE driver_id = ? AND state IN ('assigned','arriving','in_progress') LIMIT 1")
    .get(driverId) as { id: string } | undefined;
  if (b) deps.notifier.driverLocation(b.id, lat, lng);
}
