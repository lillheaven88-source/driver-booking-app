import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import type { Deps } from '../app.ts';
import { getSessionUser } from '../auth/sessions.ts';
import type { Booking } from '../bookings/repo.ts';
import { bookingView } from '../bookings/routes.ts';
import { updateLocation } from '../drivers/presence.ts';
import { getUser, type User } from '../users/repo.ts';
import type { Notifier, OfferView } from './notifier.ts';

const ADMIN_VIEWER = { role: 'admin' } as User;

function cookieToken(header: string | undefined): string | null {
  const m = /(?:^|;\s*)sid=([^;]+)/.exec(header ?? '');
  return m ? decodeURIComponent(m[1]!) : null;
}

const isNum = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

export function attachRealtime(httpServer: HttpServer, deps: Deps): { io: Server; notifier: Notifier } {
  const io = new Server(httpServer, {
    cors: { origin: deps.config.corsOrigins.length ? deps.config.corsOrigins : true, credentials: true },
  });

  io.use((socket, next) => {
    const token = (socket.handshake.auth?.token as string | undefined) ?? cookieToken(socket.handshake.headers.cookie);
    const user = token ? getSessionUser(deps.db, token, deps.clock) : null;
    if (!user || user.status !== 'active') return next(new Error('unauthorized'));
    socket.data.userId = user.id;
    next();
  });

  io.on('connection', (socket) => {
    const user = getUser(deps.db, socket.data.userId as string);
    if (!user) return socket.disconnect(true);
    void socket.join(`user:${user.id}`);
    if (user.role === 'admin') void socket.join('admins');
    if (user.role === 'driver') {
      socket.on('driver:location', (p: { lat?: unknown; lng?: unknown }) => {
        const fresh = getUser(deps.db, user.id);
        if (!fresh || fresh.status !== 'active') return socket.disconnect(true);
        if (!isNum(p?.lat, -90, 90) || !isNum(p?.lng, -180, 180)) return;
        updateLocation(deps, user.id, p.lat, p.lng);
      });
    }
  });

  const emitBooking = (b: Booking, prevDriverId?: string | null) => {
    const customer = getUser(deps.db, b.customerId);
    if (customer) io.to(`user:${customer.id}`).emit('booking:update', bookingView(deps, b, customer));
    for (const id of new Set([b.driverId, prevDriverId].filter(Boolean) as string[])) {
      const d = getUser(deps.db, id);
      if (d) io.to(`user:${d.id}`).emit('booking:update', bookingView(deps, b, d));
    }
    io.to('admins').emit('booking:update', bookingView(deps, b, ADMIN_VIEWER));
  };

  const notifier: Notifier = {
    bookingUpdated: emitBooking,
    offerNew: (driverId: string, offer: OfferView) => void io.to(`user:${driverId}`).emit('offer:new', offer),
    offerWithdrawn: (driverId: string, bookingId: string) => void io.to(`user:${driverId}`).emit('offer:withdrawn', { bookingId }),
    driverLocation: (bookingId: string, lat: number, lng: number) => {
      const b = deps.db.prepare('SELECT customer_id FROM bookings WHERE id = ?').get(bookingId) as { customer_id: string } | undefined;
      if (b) io.to(`user:${b.customer_id}`).emit('driver:location', { bookingId, lat, lng });
      io.to('admins').emit('driver:location', { bookingId, lat, lng });
    },
    adminAlert: (kind: string, payload: object) => void io.to('admins').emit('admin:alert', { kind, ...payload }),
    driverPresence: (driverId: string, lat: number, lng: number) => void io.to('admins').emit('driver:presence', { driverId, lat, lng }),
  };
  return { io, notifier };
}
