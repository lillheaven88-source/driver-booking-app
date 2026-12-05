import { driverShare, finalPrice } from '@dilber/shared';
import type { Deps } from '../app.ts';
import { getBookingRow, snapshotOf, transition, type Booking, type BookingRow } from '../bookings/repo.ts';
import type { OrderInfo } from '../bookings/service.ts';
import { tx } from '../db/index.ts';
import { adjustEarning, recordEarning } from '../ledger/ledger.ts';
import { badRequest, conflict, notFound, tooMany } from '../lib/errors.ts';
import { newId } from '../lib/ids.ts';
import type { Matcher } from '../matching/types.ts';
import { getSettings } from '../settings/store.ts';
import type { User } from '../users/repo.ts';

const MAX_OTP_ATTEMPTS = 5;
const H = 3600_000;

export class TripService {
  private deps: Deps;
  private matcher: Matcher;

  constructor(deps: Deps, matcher: Matcher) {
    this.deps = deps;
    this.matcher = matcher;
  }

  private driverBooking(driverId: string, bookingId: string): BookingRow {
    const r = getBookingRow(this.deps.db, bookingId);
    if (!r || r.driver_id !== driverId) throw notFound('booking_not_found');
    return r;
  }

  arrived(driverId: string, bookingId: string): Booking {
    const { db, clock, notifier } = this.deps;
    this.driverBooking(driverId, bookingId);
    const b = transition(db, clock, notifier, bookingId, ['assigned'], 'arriving', driverId, { arrived_at: clock.now() });
    if (!b) throw conflict('invalid_state');
    return b;
  }

  start(driverId: string, bookingId: string, otp: string): Booking {
    const { db, clock, notifier } = this.deps;
    const r = this.driverBooking(driverId, bookingId);
    if (r.state !== 'arriving') throw conflict('invalid_state', 'Mark arrived first');
    if (r.otp_attempts >= MAX_OTP_ATTEMPTS) throw tooMany('otp_locked');
    if (otp !== r.otp) {
      db.prepare('UPDATE bookings SET otp_attempts = otp_attempts + 1 WHERE id = ?').run(bookingId);
      if (r.otp_attempts + 1 >= MAX_OTP_ATTEMPTS) notifier.adminAlert('otp_lockout', { bookingId, driverId });
      throw badRequest('wrong_otp', 'Wrong code', { triesLeft: Math.max(0, MAX_OTP_ATTEMPTS - (r.otp_attempts + 1)) });
    }
    const b = transition(db, clock, notifier, bookingId, ['arriving'], 'in_progress', driverId, { started_at: clock.now() });
    if (!b) throw conflict('invalid_state');
    return b;
  }

  end(actor: User | 'system', bookingId: string): Booking {
    const { db, clock, notifier } = this.deps;
    const r = getBookingRow(db, bookingId);
    const allowed =
      r && (actor === 'system' || actor.role === 'admin' || (actor.role === 'driver' && r.driver_id === actor.id) || (actor.role === 'customer' && r.customer_id === actor.id));
    if (!r || !allowed) throw notFound('booking_not_found');
    if (r.state !== 'in_progress' || r.started_at == null) throw conflict('invalid_state');
    const actorId = actor === 'system' ? null : actor.id;
    const snap = snapshotOf(r);
    const now = clock.now();
    const price = finalPrice(r.hours_booked, r.started_at, now, snap);
    const extra = Math.max(0, price.totalPaise - r.upfront_paise);
    return tx(db, () => {
      const b = transition(db, clock, notifier, bookingId, ['in_progress'], extra > 0 ? 'awaiting_payment' : 'completed', actorId, {
        ended_at: now,
        final_paise: price.totalPaise,
        extra_due_paise: extra,
      }, actor === 'system' ? 'auto_end' : undefined);
      if (!b) throw conflict('invalid_state');
      recordEarning(db, clock, r.driver_id!, bookingId, driverShare(price.totalPaise, snap.commissionPct));
      return b;
    });
  }

  /** Returns the open extra-charge order, creating it if needed. */
  async extraOrder(customerId: string, bookingId: string): Promise<OrderInfo> {
    const { db, clock, payments } = this.deps;
    const r = getBookingRow(db, bookingId);
    if (!r || r.customer_id !== customerId) throw notFound('booking_not_found');
    if (r.state !== 'awaiting_payment' || r.extra_due_paise <= 0) throw conflict('nothing_due');
    const existing = db
      .prepare("SELECT order_id FROM payments WHERE booking_id = ? AND kind = 'extra' AND status = 'created' AND amount_paise = ?")
      .get(bookingId, r.extra_due_paise) as { order_id: string } | undefined;
    let orderId = existing?.order_id;
    if (!orderId) {
      orderId = (await payments.createOrder(r.extra_due_paise, `${bookingId}-extra`)).orderId;
      db.prepare(
        "INSERT INTO payments (id, booking_id, kind, order_id, amount_paise, status, created_at) VALUES (?, ?, 'extra', ?, ?, 'created', ?)",
      ).run(newId('pmt'), bookingId, orderId, r.extra_due_paise, clock.now());
    }
    return { orderId, amountPaise: r.extra_due_paise, keyId: payments.keyId, mode: payments.mode };
  }

  dropout(driverId: string | null, bookingId: string, reason: string): Booking {
    const r = getBookingRow(this.deps.db, bookingId);
    if (!r || (driverId && r.driver_id !== driverId)) throw notFound('booking_not_found');
    const b = this.returnToMatching(r, driverId, `dropout: ${reason}`, true);
    this.deps.notifier.adminAlert('dropout', { bookingId, driverId: r.driver_id, reason });
    return b;
  }

  /** Admin puts an assigned booking back into matching (no dropout counted against the driver). */
  requeue(adminId: string, bookingId: string): Booking {
    const r = getBookingRow(this.deps.db, bookingId);
    if (!r) throw notFound('booking_not_found');
    return this.returnToMatching(r, adminId, 'requeued_by_admin', false);
  }

  private returnToMatching(r: BookingRow, actorId: string | null, note: string, countDropout: boolean): Booking {
    const { db, clock, notifier } = this.deps;
    const dropped = r.driver_id;
    const b = tx(db, () => {
      const b = transition(db, clock, notifier, r.id, ['assigned', 'arriving'], 'requested', actorId, {
        driver_id: null,
        assigned_at: null,
        arrived_at: null,
        otp_attempts: 0,
        matching_started_at: clock.now(),
      }, note);
      if (!b) throw conflict('invalid_state');
      if (dropped) {
        if (countDropout) db.prepare('UPDATE driver_profiles SET dropouts = dropouts + 1 WHERE user_id = ?').run(dropped);
        db.prepare("UPDATE booking_offers SET status = 'withdrawn' WHERE booking_id = ? AND driver_id = ?").run(r.id, dropped);
      }
      return b;
    });
    this.matcher.start(r.id, dropped ? [dropped] : []);
    return b;
  }

  private recomputeExtra(adminId: string, r: BookingRow, newFinal: number, waived: boolean, note: string): Booking {
    const { db, clock, notifier } = this.deps;
    const snap = snapshotOf(r);
    const extra = waived ? 0 : Math.max(0, newFinal - r.upfront_paise);
    return tx(db, () => {
      // Any open extra order no longer matches the amount.
      db.prepare("UPDATE payments SET status = 'failed' WHERE booking_id = ? AND kind = 'extra' AND status = 'created'").run(r.id);
      const patch = { final_paise: newFinal, extra_due_paise: extra, extra_waived: waived ? 1 : 0 };
      const b = extra > 0
        ? transition(db, clock, notifier, r.id, ['awaiting_payment'], 'awaiting_payment', adminId, patch, note)
        : transition(db, clock, notifier, r.id, ['awaiting_payment'], 'completed', adminId, patch, note);
      if (!b) throw conflict('invalid_state');
      const delta = driverShare(newFinal, snap.commissionPct) - driverShare(r.final_paise ?? newFinal, snap.commissionPct);
      adjustEarning(db, clock, r.driver_id!, r.id, delta, note);
      return b;
    });
  }

  adjustEndTime(adminId: string, bookingId: string, endedAt: number): Booking {
    const r = getBookingRow(this.deps.db, bookingId);
    if (!r) throw notFound('booking_not_found');
    if (r.state !== 'awaiting_payment' || r.started_at == null) throw conflict('invalid_state');
    if (endedAt < r.started_at || endedAt > (r.ended_at ?? endedAt)) throw badRequest('invalid_end_time');
    this.deps.db.prepare('UPDATE bookings SET ended_at = ? WHERE id = ?').run(endedAt, bookingId);
    const price = finalPrice(r.hours_booked, r.started_at, endedAt, snapshotOf(r));
    return this.recomputeExtra(adminId, r, price.totalPaise, false, 'end_time_adjusted');
  }

  waiveExtra(adminId: string, bookingId: string): Booking {
    const r = getBookingRow(this.deps.db, bookingId);
    if (!r) throw notFound('booking_not_found');
    if (r.state !== 'awaiting_payment') throw conflict('invalid_state');
    return this.recomputeExtra(adminId, r, r.upfront_paise, true, 'extra_waived');
  }

  /** Periodic housekeeping (every 30 s). */
  sweep() {
    const { db, clock } = this.deps;
    const s = getSettings(db);
    const now = clock.now();
    const overdue = db
      .prepare("SELECT id FROM bookings WHERE state = 'in_progress' AND started_at + (hours_booked + ?) * ? <= ?")
      .all(s.autoEndExtraHours, H, now) as { id: string }[];
    for (const o of overdue) {
      try {
        this.end('system', o.id);
        this.deps.notifier.adminAlert('auto_end', { bookingId: o.id });
      } catch {
        /* state changed concurrently */
      }
    }
    const silent = db
      .prepare(
        `SELECT b.id FROM bookings b JOIN driver_profiles p ON p.user_id = b.driver_id
         WHERE b.state IN ('assigned', 'arriving') AND (p.last_seen_at IS NULL OR p.last_seen_at < ?)`,
      )
      .all(now - s.dropoutStaleSec * 1000) as { id: string }[];
    for (const b of silent) {
      try {
        this.dropout(null, b.id, 'driver_unreachable');
      } catch {
        /* state changed concurrently */
      }
    }
    db.prepare('UPDATE driver_profiles SET online = 0 WHERE online = 1 AND (last_seen_at IS NULL OR last_seen_at < ?)').run(
      now - s.locationStaleSec * 1000,
    );
  }
}
