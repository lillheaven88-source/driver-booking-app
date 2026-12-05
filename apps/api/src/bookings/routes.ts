import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps, Services } from '../app.ts';
import { me, requireRole } from '../auth/plugin.ts';
import { getCar } from '../cars/routes.ts';
import { notFound } from '../lib/errors.ts';
import { getUser, type User } from '../users/repo.ts';
import { getBookingRow, toBooking, type Booking } from './repo.ts';
import { requireVerifiedPhone } from '../users/routes.ts';
import { readDocument } from '../drivers/docs-store.ts';

const CreateBody = z.object({
  carId: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  address: z.string().trim().min(3).max(300),
  hours: z.number().int(),
});

const person = (u: User | null) => (u ? { id: u.id, name: u.name, photoUrl: u.photoUrl, phone: u.phone } : null);
const SHOW_DRIVER = ['assigned', 'arriving', 'in_progress', 'awaiting_payment', 'completed'];
const SHOW_CONTACT = ['assigned', 'arriving', 'in_progress'];

export function bookingView(deps: Deps, b: Booking, viewer: User) {
  const { otp, pricing: snap, ...rest } = b;
  const base = { ...rest, car: getCar(deps.db, b.carId) };
  const pricing = {
    hourlyRatePaise: snap.hourlyRatePaise,
    nightSurchargePerHourPaise: snap.nightSurchargePerHourPaise,
    nightStartHour: snap.nightStartHour,
    nightEndHour: snap.nightEndHour,
    minHours: snap.minHours,
    commissionPct: snap.commissionPct,
  };
  if (viewer.role === 'driver') {
    const c = getUser(deps.db, b.customerId);
    return { ...base, customer: SHOW_CONTACT.includes(b.state) ? person(c) : c ? { id: c.id, name: c.name } : null };
  }
  const driver = b.driverId && SHOW_DRIVER.includes(b.state) ? person(getUser(deps.db, b.driverId)) : null;
  return { ...base, otp, pricing, driver, customer: viewer.role === 'admin' ? person(getUser(deps.db, b.customerId)) : undefined };
}

export function loadVisibleBooking(deps: Deps, viewer: User, id: string): Booking {
  const r = getBookingRow(deps.db, id);
  const visible =
    r && (viewer.role === 'admin' || (viewer.role === 'customer' && r.customer_id === viewer.id) || (viewer.role === 'driver' && r.driver_id === viewer.id));
  if (!visible) throw notFound('booking_not_found');
  return toBooking(r);
}

export function bookingRoutes(app: FastifyInstance, deps: Deps, services: Services) {
  const customer = [requireRole('customer'), requireVerifiedPhone];

  app.post('/bookings', { preHandler: customer }, async (req) => {
    const body = CreateBody.parse(req.body);
    const { booking, order } = await services.bookings.create(me(req).id, body);
    return { booking: bookingView(deps, booking, me(req)), order };
  });

  app.get('/bookings', { preHandler: requireRole('customer') }, async (req) => {
    const rows = deps.db
      .prepare('SELECT * FROM bookings WHERE customer_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 100')
      .all(me(req).id) as Parameters<typeof toBooking>[0][];
    return rows.map((r) => bookingView(deps, toBooking(r), me(req)));
  });

  app.get<{ Params: { id: string } }>('/bookings/:id', { preHandler: requireRole('customer', 'driver', 'admin') }, async (req) =>
    bookingView(deps, loadVisibleBooking(deps, me(req), req.params.id), me(req)),
  );

  app.get<{ Params: { id: string } }>('/bookings/:id/pay', { preHandler: requireRole('customer') }, async (req) =>
    services.bookings.upfrontOrder(me(req).id, req.params.id),
  );

  // The assigned driver's approved face photo, for the booking's customer while the booking is active.
  app.get<{ Params: { id: string } }>('/bookings/:id/driver-photo', { preHandler: requireRole('customer') }, async (req, reply) => {
    const r = getBookingRow(deps.db, req.params.id);
    if (!r || r.customer_id !== me(req).id || !r.driver_id || !SHOW_CONTACT.includes(r.state)) throw notFound();
    const doc = deps.db
      .prepare("SELECT id FROM driver_documents WHERE driver_id = ? AND kind = 'photo'")
      .get(r.driver_id) as { id: string } | undefined;
    if (!doc) throw notFound('photo_not_found');
    const file = readDocument(deps, doc.id, me(req).id);
    reply.header('content-type', file.mime).header('cache-control', 'no-store');
    return reply.send(file.data);
  });

  app.post<{ Params: { id: string } }>('/bookings/:id/cancel', { preHandler: requireRole('customer') }, async (req) =>
    bookingView(deps, await services.bookings.cancel(me(req), req.params.id), me(req)),
  );
}
