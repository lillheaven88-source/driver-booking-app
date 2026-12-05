import type { BookingState } from '@dilber/shared';
import type { Db } from '../db/index.ts';
import type { Clock } from '../lib/clock.ts';
import { newId } from '../lib/ids.ts';
import type { Notifier } from '../realtime/notifier.ts';
import type { Settings } from '../settings/store.ts';

export type BookingRow = {
  id: string;
  customer_id: string;
  car_id: string;
  driver_id: string | null;
  pickup_lat: number;
  pickup_lng: number;
  pickup_address: string;
  hours_booked: number;
  state: BookingState;
  otp: string;
  otp_attempts: number;
  upfront_paise: number;
  final_paise: number | null;
  extra_due_paise: number;
  extra_waived: number;
  price_snapshot: string;
  matching_started_at: number | null;
  assigned_at: number | null;
  arrived_at: number | null;
  started_at: number | null;
  ended_at: number | null;
  created_at: number;
};

/** Full booking (internal). Views strip fields per audience. */
export type Booking = {
  id: string;
  customerId: string;
  carId: string;
  driverId: string | null;
  pickup: { lat: number; lng: number; address: string };
  hoursBooked: number;
  state: BookingState;
  otp: string;
  upfrontPaise: number;
  finalPaise: number | null;
  extraDuePaise: number;
  extraWaived: boolean;
  assignedAt: number | null;
  arrivedAt: number | null;
  startedAt: number | null;
  endedAt: number | null;
  createdAt: number;
  /** Pricing settings frozen at booking time (never shown to drivers). */
  pricing: Settings;
};

export function toBooking(r: BookingRow): Booking {
  return {
    id: r.id,
    customerId: r.customer_id,
    carId: r.car_id,
    driverId: r.driver_id,
    pickup: { lat: r.pickup_lat, lng: r.pickup_lng, address: r.pickup_address },
    hoursBooked: r.hours_booked,
    state: r.state,
    otp: r.otp,
    upfrontPaise: r.upfront_paise,
    finalPaise: r.final_paise,
    extraDuePaise: r.extra_due_paise,
    extraWaived: r.extra_waived === 1,
    assignedAt: r.assigned_at,
    arrivedAt: r.arrived_at,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    createdAt: r.created_at,
    pricing: JSON.parse(r.price_snapshot) as Settings,
  };
}

export function getBookingRow(db: Db, id: string): BookingRow | undefined {
  return db.prepare('SELECT * FROM bookings WHERE id = ?').get(id) as BookingRow | undefined;
}

export function getBooking(db: Db, id: string): Booking | null {
  const r = getBookingRow(db, id);
  return r ? toBooking(r) : null;
}

export const snapshotOf = (r: BookingRow): Settings => JSON.parse(r.price_snapshot) as Settings;

export function addEvent(db: Db, clock: Clock, bookingId: string, state: BookingState, actorId: string | null, note?: string) {
  db.prepare('INSERT INTO booking_events (id, booking_id, state, actor_id, note, at) VALUES (?, ?, ?, ?, ?, ?)').run(
    newId('evt'),
    bookingId,
    state,
    actorId,
    note ?? null,
    clock.now(),
  );
}

type Patch = Partial<Omit<BookingRow, 'id' | 'state'>>;

/**
 * Atomic compare-and-set state change. Returns null when the booking is not in one of `from`.
 * Writes a booking_events row and notifies.
 */
export function transition(
  db: Db,
  clock: Clock,
  notifier: Notifier,
  bookingId: string,
  from: BookingState[],
  to: BookingState,
  actorId: string | null,
  patch: Patch = {},
  note?: string,
): Booking | null {
  const prev = db.prepare('SELECT driver_id FROM bookings WHERE id = ?').get(bookingId) as { driver_id: string | null } | undefined;
  const keys = Object.keys(patch) as (keyof Patch)[];
  const sets = ['state = ?', ...keys.map((k) => `${k} = ?`)].join(', ');
  const placeholders = from.map(() => '?').join(', ');
  const res = db
    .prepare(`UPDATE bookings SET ${sets} WHERE id = ? AND state IN (${placeholders})`)
    .run(to, ...keys.map((k) => patch[k] as never), bookingId, ...from);
  if (res.changes === 0) return null;
  addEvent(db, clock, bookingId, to, actorId, note);
  const b = getBooking(db, bookingId)!;
  notifier.bookingUpdated(b, prev?.driver_id && prev.driver_id !== b.driverId ? prev.driver_id : null);
  return b;
}
