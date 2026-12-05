import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps, Services } from '../app.ts';
import { me, requireRole } from '../auth/plugin.ts';
import { getBookingRow, toBooking, type BookingRow } from '../bookings/repo.ts';
import { bookingView } from '../bookings/routes.ts';
import { tx } from '../db/index.ts';
import { driverBalance, owedByDriver, recordPayout } from '../ledger/ledger.ts';
import { badRequest, notFound } from '../lib/errors.ts';
import { getUser } from '../users/repo.ts';

type P = { Params: { id: string } };
const Range = z.object({
  from: z.coerce.number().int().optional(),
  to: z.coerce.number().int().optional(),
  state: z.string().optional(),
});

export function adminOpsRoutes(app: FastifyInstance, deps: Deps, services: Services) {
  const pre = requireRole('admin');
  const range = (q: unknown) => {
    const r = Range.parse(q);
    return { from: r.from ?? 0, to: r.to ?? Number.MAX_SAFE_INTEGER, state: r.state ?? null };
  };

  app.get('/admin/bookings', { preHandler: pre }, async (req) => {
    const q = range(req.query);
    const rows = deps.db
      .prepare(
        `SELECT * FROM bookings WHERE (? IS NULL OR state = ?) AND created_at >= ? AND created_at < ?
         ORDER BY created_at DESC LIMIT 500`,
      )
      .all(q.state, q.state, q.from, q.to) as BookingRow[];
    return rows.map((r) => bookingView(deps, toBooking(r), me(req)));
  });

  app.get<P>('/admin/bookings/:id', { preHandler: pre }, async (req) => {
    const r = getBookingRow(deps.db, req.params.id);
    if (!r) throw notFound('booking_not_found');
    const q = (sql: string) => deps.db.prepare(sql).all(r.id);
    return {
      booking: bookingView(deps, toBooking(r), me(req)),
      events: q('SELECT state, actor_id AS actorId, note, at FROM booking_events WHERE booking_id = ? ORDER BY at, rowid'),
      offers: q('SELECT driver_id AS driverId, round, status, created_at AS createdAt FROM booking_offers WHERE booking_id = ? ORDER BY created_at'),
      payments: q('SELECT kind, order_id AS orderId, payment_id AS paymentId, amount_paise AS amountPaise, status, created_at AS createdAt FROM payments WHERE booking_id = ? ORDER BY created_at'),
      refunds: q(
        `SELECT r.id, r.refund_id AS refundId, r.amount_paise AS amountPaise, r.created_at AS createdAt,
           CASE r.refund_id WHEN 'pending' THEN 'pending' WHEN 'failed' THEN 'failed' ELSE 'done' END AS status
         FROM refunds r
         JOIN payments p ON p.payment_id = r.payment_id WHERE p.booking_id = ?`,
      ),
    };
  });

  app.post<P>('/admin/bookings/:id/cancel', { preHandler: pre }, async (req) =>
    bookingView(deps, await services.bookings.cancel(me(req), req.params.id), me(req)),
  );
  app.post<P>('/admin/bookings/:id/requeue', { preHandler: pre }, async (req) =>
    bookingView(deps, services.trips.requeue(me(req).id, req.params.id), me(req)),
  );

  app.post<P>('/admin/refunds/:id/retry', { preHandler: pre }, async (req) => {
    await services.bookings.retryRefund(req.params.id);
    return deps.db.prepare('SELECT id, payment_id AS paymentId, refund_id AS refundId, amount_paise AS amountPaise FROM refunds WHERE id = ?').get(req.params.id);
  });

  app.get('/admin/drivers/online', { preHandler: pre }, async () =>
    deps.db
      .prepare(
        `SELECT u.id, u.name, u.phone, p.last_lat AS lat, p.last_lng AS lng, p.last_seen_at AS lastSeenAt,
           (SELECT b.state FROM bookings b WHERE b.driver_id = u.id AND b.state IN ('assigned','arriving','in_progress') LIMIT 1) AS bookingState
         FROM driver_profiles p JOIN users u ON u.id = p.user_id WHERE p.online = 1 ORDER BY u.name`,
      )
      .all(),
  );

  app.get('/admin/payments', { preHandler: pre }, async (req) => {
    const q = range(req.query);
    return deps.db
      .prepare(
        `SELECT id, booking_id AS bookingId, kind, order_id AS orderId, payment_id AS paymentId, amount_paise AS amountPaise,
           status, created_at AS createdAt FROM payments WHERE created_at >= ? AND created_at < ? ORDER BY created_at DESC LIMIT 1000`,
      )
      .all(q.from, q.to);
  });

  app.get('/admin/unpaid-extra', { preHandler: pre }, async (req) =>
    (deps.db.prepare("SELECT * FROM bookings WHERE state = 'awaiting_payment' ORDER BY ended_at").all() as BookingRow[]).map((r) =>
      bookingView(deps, toBooking(r), me(req)),
    ),
  );

  app.get('/admin/payouts', { preHandler: pre }, async (req) => {
    const q = range(req.query);
    return owedByDriver(deps.db, q.from, q.to);
  });

  app.post('/admin/payouts', { preHandler: pre }, async (req) => {
    const b = z
      .object({ driverId: z.string(), amountPaise: z.number().int().positive(), note: z.string().trim().min(1).max(200) })
      .parse(req.body);
    const driver = getUser(deps.db, b.driverId);
    if (!driver || driver.role !== 'driver') throw notFound('driver_not_found');
    tx(deps.db, () => {
      if (b.amountPaise > driverBalance(deps.db, b.driverId).owedPaise) throw badRequest('exceeds_owed');
      recordPayout(deps.db, deps.clock, b.driverId, b.amountPaise, `${b.note} (by ${me(req).email})`);
    });
    return driverBalance(deps.db, b.driverId);
  });
}
