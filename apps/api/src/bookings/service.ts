import { estimateUpfront, type BookingState } from '@dilber/shared';
import { randomInt } from 'node:crypto';
import type { Deps } from '../app.ts';
import { getOwnCar } from '../cars/routes.ts';
import { tx } from '../db/index.ts';
import { badRequest, conflict, forbidden, notFound } from '../lib/errors.ts';
import { inBangalore } from '../lib/geo.ts';
import { newId } from '../lib/ids.ts';
import type { Matcher } from '../matching/types.ts';
import { getSettings } from '../settings/store.ts';
import type { User } from '../users/repo.ts';
import { getBooking, getBookingRow, transition, type Booking } from './repo.ts';

export const ACTIVE_STATES: BookingState[] = ['requested', 'assigned', 'arriving', 'in_progress'];
export const CANCELLABLE: BookingState[] = ['pending_payment', 'requested', 'assigned', 'arriving'];
export const MAX_HOURS = 12;

export type OrderInfo = { orderId: string; amountPaise: number; keyId: string | null; mode: 'razorpay' | 'mock' };

type PaymentRow = {
  id: string;
  booking_id: string;
  kind: 'upfront' | 'extra';
  order_id: string;
  payment_id: string | null;
  amount_paise: number;
  status: 'created' | 'captured' | 'failed';
};

export class BookingService {
  private deps: Deps;
  private matcher: Matcher;

  constructor(deps: Deps, matcher: Matcher) {
    this.deps = deps;
    this.matcher = matcher;
  }

  async create(
    customerId: string,
    input: { carId: string; lat: number; lng: number; address: string; hours: number },
  ): Promise<{ booking: Booking; order: OrderInfo }> {
    const { db, clock, payments } = this.deps;
    const settings = getSettings(db);
    getOwnCar(db, customerId, input.carId);
    if (!Number.isInteger(input.hours) || input.hours < settings.minHours || input.hours > MAX_HOURS) {
      throw badRequest('invalid_hours', `Hours must be between ${settings.minHours} and ${MAX_HOURS}`);
    }
    if (!inBangalore(input)) throw badRequest('outside_service_area');

    const blocking = db
      .prepare(`SELECT state FROM bookings WHERE customer_id = ? AND state IN ('awaiting_payment', ${ACTIVE_STATES.map(() => '?').join(',')})`)
      .all(customerId, ...ACTIVE_STATES) as { state: BookingState }[];
    if (blocking.some((b) => b.state === 'awaiting_payment')) throw conflict('unpaid_extra');
    if (blocking.length) throw conflict('active_booking');

    // Abandoned unpaid bookings are superseded by the new one.
    const stale = db.prepare("SELECT id FROM bookings WHERE customer_id = ? AND state = 'pending_payment'").all(customerId) as { id: string }[];
    for (const s of stale) transition(db, clock, this.deps.notifier, s.id, ['pending_payment'], 'cancelled', customerId, {}, 'superseded');

    const price = estimateUpfront(input.hours, clock.now() + settings.upfrontStartOffsetMin * 60_000, settings);
    const id = newId('bkg');
    const order = await payments.createOrder(price.totalPaise, id);
    const now = clock.now();
    tx(db, () => {
      db.prepare(
        `INSERT INTO bookings (id, customer_id, car_id, pickup_lat, pickup_lng, pickup_address, hours_booked, state, otp,
           upfront_paise, price_snapshot, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?, ?, ?)`,
      ).run(
        id,
        customerId,
        input.carId,
        input.lat,
        input.lng,
        input.address,
        input.hours,
        String(randomInt(0, 10_000)).padStart(4, '0'),
        price.totalPaise,
        JSON.stringify(settings),
        now,
      );
      db.prepare(
        "INSERT INTO payments (id, booking_id, kind, order_id, amount_paise, status, created_at) VALUES (?, ?, 'upfront', ?, ?, 'created', ?)",
      ).run(newId('pmt'), id, order.orderId, price.totalPaise, now);
    });
    return {
      booking: getBooking(db, id)!,
      order: { orderId: order.orderId, amountPaise: price.totalPaise, keyId: payments.keyId, mode: payments.mode },
    };
  }

  /** Idempotent. Called from checkout verification, webhook and mock-pay. */
  async confirmPayment(orderId: string, paymentId: string): Promise<Booking> {
    const { db, clock, notifier } = this.deps;
    const result = tx(db, () => {
      const p = db.prepare('SELECT * FROM payments WHERE order_id = ?').get(orderId) as PaymentRow | undefined;
      if (!p) throw notFound('order_not_found');
      if (p.status === 'captured') return { booking: getBooking(db, p.booking_id)!, action: 'none' as const, paymentRowId: p.id };
      const wasVoided = p.status === 'failed';
      db.prepare("UPDATE payments SET status = 'captured', payment_id = ? WHERE id = ?").run(paymentId, p.id);
      if (p.kind === 'upfront') {
        const b = transition(db, clock, notifier, p.booking_id, ['pending_payment'], 'requested', null, {
          matching_started_at: clock.now(),
        });
        return b
          ? { booking: b, action: 'match' as const, paymentRowId: p.id }
          : { booking: getBooking(db, p.booking_id)!, action: 'refund_upfront' as const, paymentRowId: p.id };
      }
      // Extra charge: only an order matching the amount currently due may settle it.
      const row = getBookingRow(db, p.booking_id)!;
      const current = !wasVoided && row.state === 'awaiting_payment' && row.extra_due_paise === p.amount_paise;
      const b = current
        ? transition(db, clock, notifier, p.booking_id, ['awaiting_payment'], 'completed', null, { extra_due_paise: 0 })
        : null;
      return b
        ? { booking: b, action: 'none' as const, paymentRowId: p.id }
        : { booking: getBooking(db, p.booking_id)!, action: 'refund_stale_extra' as const, paymentRowId: p.id };
    });
    if (result.action === 'match') this.matcher.start(result.booking.id);
    if (result.action === 'refund_upfront') await this.refundUpfront(result.booking.id);
    if (result.action === 'refund_stale_extra') {
      await this.refundPayment(result.paymentRowId);
      notifier.adminAlert('stale_extra_payment_refunded', { bookingId: result.booking.id, orderId });
    }
    return result.booking;
  }

  /** The open upfront order of an unpaid booking, so checkout can be reopened after a reload. */
  upfrontOrder(customerId: string, bookingId: string): OrderInfo {
    const { db, payments } = this.deps;
    const row = getBookingRow(db, bookingId);
    if (!row || row.customer_id !== customerId) throw notFound('booking_not_found');
    const p = db
      .prepare("SELECT order_id, amount_paise FROM payments WHERE booking_id = ? AND kind = 'upfront' AND status = 'created'")
      .get(bookingId) as { order_id: string; amount_paise: number } | undefined;
    if (row.state !== 'pending_payment' || !p) throw conflict('not_payable');
    return { orderId: p.order_id, amountPaise: p.amount_paise, keyId: payments.keyId, mode: payments.mode };
  }

  async cancel(actor: User, bookingId: string): Promise<Booking> {
    const { db, clock, notifier } = this.deps;
    const row = getBookingRow(db, bookingId);
    if (!row || (actor.role === 'customer' && row.customer_id !== actor.id)) throw notFound('booking_not_found');
    if (actor.role === 'driver') throw forbidden();
    const b = tx(db, () => {
      const updated = transition(db, clock, notifier, bookingId, CANCELLABLE, 'cancelled', actor.id, { driver_id: null });
      if (!updated) throw conflict('not_cancellable');
      this.withdrawPendingOffers(bookingId);
      return updated;
    });
    this.matcher.stop(bookingId);
    await this.refundUpfront(bookingId);
    return b;
  }

  withdrawPendingOffers(bookingId: string) {
    const { db, notifier } = this.deps;
    const pending = db.prepare("SELECT driver_id FROM booking_offers WHERE booking_id = ? AND status = 'pending'").all(bookingId) as {
      driver_id: string;
    }[];
    db.prepare("UPDATE booking_offers SET status = 'withdrawn' WHERE booking_id = ? AND status = 'pending'").run(bookingId);
    for (const o of pending) notifier.offerWithdrawn(o.driver_id, bookingId);
  }

  /** Refunds the captured upfront payment in full, at most once. */
  async refundUpfront(bookingId: string): Promise<void> {
    const p = this.deps.db
      .prepare("SELECT id FROM payments WHERE booking_id = ? AND kind = 'upfront' AND status = 'captured'")
      .get(bookingId) as { id: string } | undefined;
    if (p) await this.refundPayment(p.id);
  }

  /** Refunds a captured payment in full, at most once (a refunds row is reserved before the gateway call). */
  async refundPayment(paymentRowId: string): Promise<void> {
    const { db, clock } = this.deps;
    const p = db
      .prepare(
        `SELECT p.* FROM payments p WHERE p.id = ? AND p.status = 'captured' AND p.payment_id IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM refunds r WHERE r.payment_id = p.payment_id)`,
      )
      .get(paymentRowId) as PaymentRow | undefined;
    if (!p || !p.payment_id) return;
    const rowId = newId('rfd');
    db.prepare("INSERT INTO refunds (id, payment_id, refund_id, amount_paise, created_at) VALUES (?, ?, 'pending', ?, ?)").run(
      rowId,
      p.payment_id,
      p.amount_paise,
      clock.now(),
    );
    await this.sendRefund(rowId, p.booking_id, p.payment_id, p.amount_paise);
  }

  /** Retries a refund that failed or was left unconfirmed by a crash. */
  async retryRefund(refundRowId: string): Promise<void> {
    const { db } = this.deps;
    const r = db.prepare('SELECT * FROM refunds WHERE id = ?').get(refundRowId) as
      | { id: string; payment_id: string; refund_id: string; amount_paise: number }
      | undefined;
    if (!r) throw notFound('refund_not_found');
    const claimed = db.prepare("UPDATE refunds SET refund_id = 'pending' WHERE id = ? AND refund_id = 'failed'").run(r.id);
    if (claimed.changes === 0) throw conflict('refund_not_retryable');
    const p = db.prepare('SELECT booking_id FROM payments WHERE payment_id = ?').get(r.payment_id) as { booking_id: string } | undefined;
    await this.sendRefund(r.id, p?.booking_id ?? null, r.payment_id, r.amount_paise);
  }

  private async sendRefund(rowId: string, bookingId: string | null, paymentId: string, amountPaise: number) {
    const { db, payments } = this.deps;
    try {
      const r = await payments.refund(paymentId, amountPaise);
      db.prepare('UPDATE refunds SET refund_id = ? WHERE id = ?').run(r.refundId, rowId);
    } catch (e) {
      db.prepare("UPDATE refunds SET refund_id = 'failed' WHERE id = ?").run(rowId);
      this.deps.notifier.adminAlert('refund_failed', { refundRowId: rowId, bookingId, paymentId, error: String(e) });
    }
  }
}
