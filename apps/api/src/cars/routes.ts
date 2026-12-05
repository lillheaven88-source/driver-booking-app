import type { Transmission } from '@dilber/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app.ts';
import { me, requireRole } from '../auth/plugin.ts';
import type { Db } from '../db/index.ts';
import { conflict, notFound } from '../lib/errors.ts';
import { newId } from '../lib/ids.ts';
import { requireVerifiedPhone } from '../users/routes.ts';

export type Car = { id: string; make: string; model: string; regNo: string; transmission: Transmission };
type CarRow = { id: string; customer_id: string; make: string; model: string; reg_no: string; transmission: Transmission };

const toCar = (r: CarRow): Car => ({ id: r.id, make: r.make, model: r.model, regNo: r.reg_no, transmission: r.transmission });

export function getOwnCar(db: Db, customerId: string, carId: string): Car {
  const r = db.prepare('SELECT * FROM cars WHERE id = ? AND customer_id = ? AND deleted = 0').get(carId, customerId) as
    | CarRow
    | undefined;
  if (!r) throw notFound('car_not_found');
  return toCar(r);
}

export function getCar(db: Db, carId: string): Car | null {
  const r = db.prepare('SELECT * FROM cars WHERE id = ?').get(carId) as CarRow | undefined;
  return r ? toCar(r) : null;
}

const CarBody = z.object({
  make: z.string().trim().min(1).max(40),
  model: z.string().trim().min(1).max(40),
  regNo: z.string().transform((s) => s.replace(/\s+/g, '').toUpperCase()).pipe(z.string().min(4).max(13)),
  transmission: z.enum(['manual', 'automatic']),
});

export function carRoutes(app: FastifyInstance, deps: Deps) {
  const pre = [requireRole('customer'), requireVerifiedPhone];

  app.get('/cars', { preHandler: pre }, async (req) =>
    (deps.db.prepare('SELECT * FROM cars WHERE customer_id = ? AND deleted = 0 ORDER BY created_at').all(me(req).id) as CarRow[]).map(toCar),
  );

  app.post('/cars', { preHandler: pre }, async (req) => {
    const b = CarBody.parse(req.body);
    const id = newId('car');
    deps.db
      .prepare('INSERT INTO cars (id, customer_id, make, model, reg_no, transmission, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, me(req).id, b.make, b.model, b.regNo, b.transmission, deps.clock.now());
    return getOwnCar(deps.db, me(req).id, id);
  });

  app.delete<{ Params: { id: string } }>('/cars/:id', { preHandler: pre }, async (req) => {
    const car = getOwnCar(deps.db, me(req).id, req.params.id);
    const active = deps.db
      .prepare("SELECT 1 FROM bookings WHERE car_id = ? AND state NOT IN ('completed','unmatched','cancelled')")
      .get(car.id);
    if (active) throw conflict('car_in_use');
    deps.db.prepare('UPDATE cars SET deleted = 1 WHERE id = ?').run(car.id);
    return { ok: true };
  });
}
