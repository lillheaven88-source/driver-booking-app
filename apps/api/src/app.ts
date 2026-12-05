import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import Fastify, { type FastifyInstance } from 'fastify';
import { ZodError } from 'zod';
import type { Config } from './config.ts';
import type { Db } from './db/index.ts';
import type { Clock } from './lib/clock.ts';
import { HttpError } from './lib/errors.ts';
import type { GoogleVerifier } from './auth/google.ts';
import { registerAuth } from './auth/plugin.ts';
import { authRoutes } from './auth/routes.ts';
import type { SmsSender } from './sms/sender.ts';
import { userRoutes } from './users/routes.ts';
import { settingsRoutes } from './admin/settings-routes.ts';
import { carRoutes } from './cars/routes.ts';
import { driverRoutes } from './drivers/routes.ts';
import { adminDriverRoutes } from './admin/driver-routes.ts';

export type Deps = {
  config: Config;
  db: Db;
  clock: Clock;
  googleVerifier: GoogleVerifier;
  sms: SmsSender;
};

export async function buildApp(deps: Deps): Promise<FastifyInstance> {
  const app = Fastify({ logger: deps.config.nodeEnv === 'development' });

  await app.register(cookie);
  await app.register(cors, {
    origin: deps.config.corsOrigins.length ? deps.config.corsOrigins : true,
    credentials: true,
  });
  await app.register(multipart, { limits: { fileSize: 5 * 1024 * 1024, files: 1 } });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({ code: 'validation', issues: err.issues });
    }
    if (err instanceof HttpError) {
      return reply.status(err.status).send({ code: err.code, message: (err as Error).message });
    }
    const status = (err as { statusCode?: number }).statusCode;
    if (status && status < 500) {
      return reply.status(status).send({ code: (err as { code?: string }).code ?? 'error', message: (err as Error).message });
    }
    app.log.error(err);
    return reply.status(500).send({ code: 'internal' });
  });
  app.setNotFoundHandler((_req, reply) => reply.status(404).send({ code: 'not_found' }));

  registerAuth(app, deps);
  app.get('/health', async () => ({ ok: true }));
  authRoutes(app, deps);
  userRoutes(app, deps);
  settingsRoutes(app, deps);
  carRoutes(app, deps);
  driverRoutes(app, deps);
  adminDriverRoutes(app, deps);

  return app;
}
