import { driverShare } from '@dilber/shared';
import type { Deps } from '../app.ts';
import { getBookingRow, snapshotOf, transition, type Booking, type BookingRow } from '../bookings/repo.ts';
import { getCar } from '../cars/routes.ts';
import { tx } from '../db/index.ts';
import { conflict } from '../lib/errors.ts';
import { haversineKm } from '../lib/geo.ts';
import { newId } from '../lib/ids.ts';
import type { OfferView } from '../realtime/notifier.ts';
import { getSettings } from '../settings/store.ts';
import type { Matcher } from './types.ts';

type Session = { startedAt: number; round: number; exclude: Set<string>; timer: TimerHandle | null };
type Candidate = { user_id: string; last_lat: number; last_lng: number };

export type TimerHandle = unknown;
export type Timers = { setTimeout(fn: () => void, ms: number): TimerHandle; clearTimeout(h: TimerHandle): void };
const realTimers: Timers = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as NodeJS.Timeout) };

export class MatchingEngine implements Matcher {
  private deps: Deps;
  private onUnmatched: (bookingId: string) => Promise<void>;
  private timers: Timers;
  private sessions = new Map<string, Session>();

  constructor(deps: Deps, onUnmatched: (bookingId: string) => Promise<void>, timers: Timers = realTimers) {
    this.deps = deps;
    this.onUnmatched = onUnmatched;
    this.timers = timers;
  }

  start(bookingId: string, exclude: string[] = []) {
    this.stop(bookingId);
    this.sessions.set(bookingId, { startedAt: this.deps.clock.now(), round: 0, exclude: new Set(exclude), timer: null });
    this.runRound(bookingId);
  }

  stop(bookingId: string) {
    const s = this.sessions.get(bookingId);
    if (s?.timer) this.timers.clearTimeout(s.timer);
    this.sessions.delete(bookingId);
  }

  /** Number of bookings currently being matched (for diagnostics/tests). */
  get active() {
    return this.sessions.size;
  }

  private runRound(bookingId: string) {
    const { db, clock, notifier } = this.deps;
    const s = this.sessions.get(bookingId);
    if (!s) return;
    const row = getBookingRow(db, bookingId);
    if (!row || row.state !== 'requested') return this.stop(bookingId);

    const settings = getSettings(db);
    this.expirePending(bookingId);
    const elapsed = clock.now() - s.startedAt;
    if (elapsed >= settings.matchTimeoutSec * 1000) {
      this.stop(bookingId);
      const b = transition(db, clock, notifier, bookingId, ['requested'], 'unmatched', null, {}, 'no_driver_accepted');
      if (b) void this.onUnmatched(bookingId);
      return;
    }

    const radius = settings.matchRadiiKm[Math.min(s.round, settings.matchRadiiKm.length - 1)]!;
    const picks = this.candidates(row, s, settings.locationStaleSec)
      .map((c) => ({ ...c, km: haversineKm({ lat: row.pickup_lat, lng: row.pickup_lng }, { lat: c.last_lat, lng: c.last_lng }) }))
      .filter((c) => c.km <= radius)
      .sort((a, b) => a.km - b.km)
      .slice(0, settings.matchBatchSize);

    const now = clock.now();
    const window = Math.min(settings.offerWindowSec * 1000, settings.matchTimeoutSec * 1000 - elapsed);
    for (const p of picks) {
      s.exclude.add(p.user_id);
      db.prepare(
        `INSERT INTO booking_offers (id, booking_id, driver_id, round, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)
         ON CONFLICT(booking_id, driver_id) DO UPDATE SET status = 'pending', round = excluded.round, created_at = excluded.created_at`,
      ).run(newId('ofr'), bookingId, p.user_id, s.round, now);
      notifier.offerNew(p.user_id, this.offerView(row, p.km, now + window));
    }
    s.round++;
    s.timer = this.timers.setTimeout(() => this.runRound(bookingId), window);
  }

  private candidates(row: BookingRow, s: Session, staleSec: number): Candidate[] {
    const car = getCar(this.deps.db, row.car_id);
    const rows = this.deps.db
      .prepare(
        `SELECT p.user_id, p.last_lat, p.last_lng FROM driver_profiles p JOIN users u ON u.id = p.user_id
         WHERE p.approval_status = 'approved' AND u.status = 'active' AND p.online = 1
           AND p.last_seen_at >= ? AND p.last_lat IS NOT NULL
           AND (',' || p.transmissions || ',') LIKE ?
           AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.driver_id = p.user_id AND b.state IN ('assigned','arriving','in_progress'))
           AND NOT EXISTS (SELECT 1 FROM booking_offers o JOIN bookings ob ON ob.id = o.booking_id
                           WHERE o.driver_id = p.user_id AND o.status = 'pending' AND ob.state = 'requested')`,
      )
      .all(this.deps.clock.now() - staleSec * 1000, `%,${car?.transmission ?? ''},%`) as Candidate[];
    return rows.filter((r) => !s.exclude.has(r.user_id));
  }

  private expirePending(bookingId: string) {
    const { db, notifier } = this.deps;
    const pending = db.prepare("SELECT driver_id FROM booking_offers WHERE booking_id = ? AND status = 'pending'").all(bookingId) as {
      driver_id: string;
    }[];
    if (!pending.length) return;
    db.prepare("UPDATE booking_offers SET status = 'expired' WHERE booking_id = ? AND status = 'pending'").run(bookingId);
    for (const p of pending) notifier.offerWithdrawn(p.driver_id, bookingId);
  }

  offerView(row: BookingRow, km: number, expiresAt: number): OfferView {
    const snap = snapshotOf(row);
    return {
      bookingId: row.id,
      pickup: { lat: row.pickup_lat, lng: row.pickup_lng, address: row.pickup_address },
      distanceKm: Math.round(km * 10) / 10,
      hours: row.hours_booked,
      transmission: getCar(this.deps.db, row.car_id)?.transmission ?? 'manual',
      estimatedEarningPaise: driverShare(row.upfront_paise, snap.commissionPct),
      expiresAt,
    };
  }

  accept(driverId: string, bookingId: string): Booking {
    const { db, clock, notifier } = this.deps;
    const b = tx(db, () => {
      const offer = db
        .prepare("SELECT id FROM booking_offers WHERE booking_id = ? AND driver_id = ? AND status = 'pending'")
        .get(bookingId, driverId) as { id: string } | undefined;
      if (!offer) throw conflict('offer_not_available');
      const busy = db
        .prepare("SELECT 1 FROM bookings WHERE driver_id = ? AND state IN ('assigned','arriving','in_progress')")
        .get(driverId);
      if (busy) throw conflict('driver_busy');
      const updated = transition(db, clock, notifier, bookingId, ['requested'], 'assigned', driverId, {
        driver_id: driverId,
        assigned_at: clock.now(),
      });
      if (!updated) throw conflict('already_taken');
      db.prepare("UPDATE booking_offers SET status = 'accepted' WHERE id = ?").run(offer.id);
      const others = db
        .prepare("SELECT driver_id FROM booking_offers WHERE booking_id = ? AND status = 'pending'")
        .all(bookingId) as { driver_id: string }[];
      db.prepare("UPDATE booking_offers SET status = 'withdrawn' WHERE booking_id = ? AND status = 'pending'").run(bookingId);
      for (const o of others) notifier.offerWithdrawn(o.driver_id, bookingId);
      return updated;
    });
    this.stop(bookingId);
    return b;
  }

  decline(driverId: string, bookingId: string) {
    const res = this.deps.db
      .prepare("UPDATE booking_offers SET status = 'declined' WHERE booking_id = ? AND driver_id = ? AND status = 'pending'")
      .run(bookingId, driverId);
    if (res.changes === 0) throw conflict('offer_not_available');
    this.sessions.get(bookingId)?.exclude.add(driverId);
  }

  pendingOffers(driverId: string): OfferView[] {
    const { db } = this.deps;
    const settings = getSettings(db);
    const rows = db
      .prepare(
        `SELECT b.*, o.created_at AS offered_at, p.last_lat, p.last_lng FROM booking_offers o
         JOIN bookings b ON b.id = o.booking_id JOIN driver_profiles p ON p.user_id = o.driver_id
         WHERE o.driver_id = ? AND o.status = 'pending' AND b.state = 'requested'`,
      )
      .all(driverId) as (BookingRow & { offered_at: number; last_lat: number; last_lng: number })[];
    return rows.map((r) =>
      this.offerView(
        r,
        haversineKm({ lat: r.pickup_lat, lng: r.pickup_lng }, { lat: r.last_lat, lng: r.last_lng }),
        r.offered_at + settings.offerWindowSec * 1000,
      ),
    );
  }
}
