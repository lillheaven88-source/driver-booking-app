import type { Role } from '@dilber/shared';
import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { Deps } from '../app.ts';
import { forbidden, unauthorized } from '../lib/errors.ts';
import type { User } from '../users/repo.ts';
import { getSessionUser } from './sessions.ts';

declare module 'fastify' {
  interface FastifyRequest {
    user: User | null;
    sessionToken: string | null;
  }
}

export function tokenFrom(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) return h.slice(7);
  return req.cookies?.sid ?? null;
}

export function registerAuth(app: FastifyInstance, deps: Deps) {
  app.decorateRequest('user', null);
  app.decorateRequest('sessionToken', null);
  app.addHook('onRequest', async (req) => {
    const token = tokenFrom(req);
    req.sessionToken = token;
    req.user = token ? getSessionUser(deps.db, token, deps.clock) : null;
  });
}

export function requireRole(...roles: Role[]): preHandlerHookHandler {
  return async (req) => {
    if (!req.user) throw unauthorized();
    if (req.user.status === 'suspended') throw forbidden('suspended');
    if (!roles.includes(req.user.role)) throw forbidden();
  };
}

/** Narrow req.user after requireRole ran. */
export function me(req: FastifyRequest): User {
  if (!req.user) throw unauthorized();
  return req.user;
}
