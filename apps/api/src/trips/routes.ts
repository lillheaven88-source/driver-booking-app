import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps, Services } from '../app.ts';
import { me, requireRole } from '../auth/plugin.ts';
import { toBooking, type BookingRow } from '../bookings/repo.ts';
import { bookingView } from '../bookings/routes.ts';
import { driverBalance, ledgerEntries } from '../ledger/ledger.ts';

type P = { Params: { id: string } };

export function tripRoutes(app: FastifyInstance, deps: Deps, services: Services) {
  const driver = requireRole('driver');
  const customer = requireRole('customer');
  const admin = requireRole('admin');
  const trips = services.trips;

  app.post<P>('/driver/bookings/:id/arrived', { preHandler: driver }, async (req) =>
    bookingView(deps, trips.arrived(me(req).id, req.params.id), me(req)),
  );
  app.post<P>('/driver/bookings/:id/start', { preHandler: driver }, async (req) => {
    const { otp } = z.object({ otp: z.string().regex(/^\d{4}$/) }).parse(req.body);
    return bookingView(deps, trips.start(me(req).id, req.params.id, otp), me(req));
  });
  app.post<P>('/driver/bookings/:id/end', { preHandler: driver }, async (req) =>
    bookingView(deps, trips.end(me(req), req.params.id), me(req)),
  );
  app.post<P>('/driver/bookings/:id/dropout', { preHandler: driver }, async (req) => {
    const { reason } = z.object({ reason: z.string().trim().min(1).max(300) }).parse(req.body);
    return bookingView(deps, trips.dropout(me(req).id, req.params.id, reason), me(req));
  });
  app.get('/driver/bookings/current', { preHandler: driver }, async (req, reply) => {
    const r = deps.db
      .prepare("SELECT * FROM bookings WHERE driver_id = ? AND state IN ('assigned','arriving','in_progress') LIMIT 1")
      .get(me(req).id) as BookingRow | undefined;
    if (!r) return reply.status(204).send();
    return bookingView(deps, toBooking(r), me(req));
  });
  app.get('/driver/earnings', { preHandler: driver }, async (req) => ({
    balance: driverBalance(deps.db, me(req).id),
    entries: ledgerEntries(deps.db, me(req).id),
  }));

  app.post<P>('/bookings/:id/end', { preHandler: customer }, async (req) =>
    bookingView(deps, trips.end(me(req), req.params.id), me(req)),
  );
  app.post<P>('/bookings/:id/pay-extra', { preHandler: customer }, async (req) => trips.extraOrder(me(req).id, req.params.id));

  app.post<P>('/admin/bookings/:id/adjust-end', { preHandler: admin }, async (req) => {
    const { endedAt } = z.object({ endedAt: z.number().int() }).parse(req.body);
    return bookingView(deps, trips.adjustEndTime(me(req).id, req.params.id, endedAt), me(req));
  });
  app.post<P>('/admin/bookings/:id/waive-extra', { preHandler: admin }, async (req) =>
    bookingView(deps, trips.waiveExtra(me(req).id, req.params.id), me(req)),
  );
}
