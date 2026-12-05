import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import { adminDriverRoutes } from './admin/driver-routes.ts';
import { adminOpsRoutes } from './admin/ops-routes.ts';
import { settingsRoutes } from './admin/settings-routes.ts';
import type { GoogleVerifier } from './auth/google.ts';
import { registerAuth } from './auth/plugin.ts';
import { authRoutes } from './auth/routes.ts';
import { bookingRoutes } from './bookings/routes.ts';
import { BookingService } from './bookings/service.ts';
import { carRoutes } from './cars/routes.ts';
import { configRoutes } from './config-routes.ts';
import type { Config } from './config.ts';
import type { Db } from './db/index.ts';
import { driverRoutes } from './drivers/routes.ts';
import type { Clock } from './lib/clock.ts';
import { badRequest, HttpError } from './lib/errors.ts';
import { MatchingEngine, type Timers } from './matching/engine.ts';
import { offerRoutes } from './matching/offers-routes.ts';
import type { Matcher } from './matching/types.ts';
import type { PaymentGateway } from './payments/gateway.ts';
import { paymentRoutes } from './payments/routes.ts';
import type { Notifier } from './realtime/notifier.ts';
import type { SmsSender } from './sms/sender.ts';
import { tripRoutes } from './trips/routes.ts';
import { TripService } from './trips/service.ts';
import { userRoutes } from './users/routes.ts';

export type Deps = {
  config: Config;
  db: Db;
  clock: Clock;
  googleVerifier: GoogleVerifier;
  sms: SmsSender;
  payments: PaymentGateway;
  notifier: Notifier;
  /** Override the matching engine (tests). */
  matcher?: Matcher;
  /** Override timers used by background logic (tests). */
  timers?: Timers;
};

export type Services = {
  bookings: BookingService;
  matcher: Matcher;
  /** The real engine (null when a test overrides the matcher). */
  engine: MatchingEngine | null;
  trips: TripService;
};

declare module 'fastify' {
  interface FastifyInstance {
    services: Services;
  }
  interface FastifyRequest {
    rawBody?: string;
  }
}

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.config.nodeEnv === 'development' });

  await app.register(cookie);
  await app.register(cors, {
    origin: deps.config.corsOrigins.length ? deps.config.corsOrigins : true,
    credentials: true,
  });
  await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

  // Keep the raw JSON body: Razorpay webhook signatures are computed over it.
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (req, body, done) => {
    const raw = typeof body === 'string' ? body : body.toString();
    req.rawBody = raw;
    if (!raw) return done(null, {});
    try {
      done(null, JSON.parse(raw));
    } catch {
      done(badRequest('invalid_json'), undefined);
    }
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ code: 'validation', issues: err.issues });
    }
    if (err instanceof HttpError) {
      return reply.status(err.status).send({ ...err.extra, code: err.code, message: err.message });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply.status(status).send({ code: (err as { code?: string }).code ?? 'error', message: (err as Error).message });
    }
    app.log.error(err);
    return reply.status(500).send({ code: 'internal' });
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ code: 'not_found' }));

  const services = createServices(deps);
  app.decorate('services', services);

  registerAuth(app, deps);
  app.get('/health', async () => ({ ok: true }));
  configRoutes(app, deps);
  authRoutes(app, deps);
  userRoutes(app, deps);
  settingsRoutes(app, deps);
  carRoutes(app, deps);
  driverRoutes(app, deps);
  adminDriverRoutes(app, deps);
  bookingRoutes(app, deps, services);
  paymentRoutes(app, deps, services);
  offerRoutes(app, deps, () => services.engine);
  tripRoutes(app, deps, services);
  adminOpsRoutes(app, deps, services);

  return app;
}

function createServices(deps: Deps): Services {
  // Late-bound so the matcher and booking service can reference each other.
  const services = {} as Services;
  const matcherProxy: Matcher = {
    start: (id, exclude) => services.matcher.start(id, exclude),
    stop: (id) => services.matcher.stop(id),
  };
  services.bookings = new BookingService(deps, matcherProxy);
  services.trips = new TripService(deps, matcherProxy);
  services.engine = deps.matcher ? null : new MatchingEngine(deps, (id) => services.bookings.refundUpfront(id), deps.timers);
  services.matcher = deps.matcher ?? services.engine!;
  return services;
}
