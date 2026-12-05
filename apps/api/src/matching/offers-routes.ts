import type { FastifyInstance } from 'fastify';
import type { Deps } from '../app.ts';
import { me, requireRole } from '../auth/plugin.ts';
import { bookingView } from '../bookings/routes.ts';
import type { MatchingEngine } from './engine.ts';

export function offerRoutes(app: FastifyInstance, deps: Deps, engine: () => MatchingEngine | null) {
  const pre = requireRole('driver');
  const get = () => {
    const e = engine();
    if (!e) throw new Error('matching engine not available');
    return e;
  };
  app.get('/driver/offers', { preHandler: pre }, async (req) => get().pendingOffers(me(req).id));
  app.post<{ Params: { bookingId: string } }>('/driver/offers/:bookingId/accept', { preHandler: pre }, async (req) =>
    bookingView(deps, get().accept(me(req).id, req.params.bookingId), me(req)),
  );
  app.post<{ Params: { bookingId: string } }>('/driver/offers/:bookingId/decline', { preHandler: pre }, async (req) => {
    get().decline(me(req).id, req.params.bookingId);
    return { ok: true };
  });
}
