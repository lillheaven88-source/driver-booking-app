import type { Role } from '@dilber/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app.ts';
import { devToolsEnabled } from '../config.ts';
import { tx } from '../db/index.ts';
import { conflict, notFound, unauthorized } from '../lib/errors.ts';
import { newId } from '../lib/ids.ts';
import { toUser, type User, type UserRow } from '../users/repo.ts';
import type { GoogleIdentity } from './google.ts';
import { me, requireRole } from './plugin.ts';
import { createSession, deleteSession } from './sessions.ts';

const LoginBody = z.object({ idToken: z.string().min(1), role: z.enum(['customer', 'driver']) });
const DevLoginBody = z.object({ email: z.string().email(), role: z.enum(['customer', 'driver', 'admin']) });

export function upsertUser(deps: Deps, id: GoogleIdentity, requested: Role): User {
  const { db, clock, config } = deps;
  const role: Role = config.adminEmails.includes(id.email.toLowerCase()) ? 'admin' : requested;
  return tx(db, () => {
    const existing = db.prepare('SELECT * FROM users WHERE google_sub = ?').get(id.sub) as UserRow | undefined;
    if (existing) {
      if (existing.role !== role) throw conflict('role_mismatch', `This account is registered as ${existing.role}`);
      return toUser(existing);
    }
    const userId = newId(role === 'driver' ? 'drv' : role === 'admin' ? 'adm' : 'cus');
    db.prepare(
      'INSERT INTO users (id, role, google_sub, email, name, photo_url, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(userId, role, id.sub, id.email, id.name, id.picture, clock.now());
    if (role === 'driver') db.prepare('INSERT INTO driver_profiles (user_id) VALUES (?)').run(userId);
    return toUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow);
  });
}

function issue(deps: Deps, reply: FastifyReply, user: User) {
  const token = createSession(deps.db, user.id, deps.clock);
  reply.setCookie('sid', token, {
    httpOnly: true,
    secure: deps.config.nodeEnv === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 30 * 24 * 3600,
  });
  return { token, user };
}

export function authRoutes(app: FastifyInstance, deps: Deps) {
  app.post('/auth/google', async (req, reply) => {
    const body = LoginBody.parse(req.body);
    let identity: GoogleIdentity;
    try {
      identity = await deps.googleVerifier.verify(body.idToken);
    } catch {
      throw unauthorized('invalid_google_token');
    }
    return issue(deps, reply, upsertUser(deps, identity, body.role));
  });

  app.post('/auth/dev-login', async (req, reply) => {
    if (!devToolsEnabled(deps.config, deps.payments.mode)) throw notFound();
    const body = DevLoginBody.parse(req.body);
    const identity = { sub: `dev:${body.email}`, email: body.email, name: body.email.split('@')[0]!, picture: null };
    const user = upsertUser(deps, identity, body.role === 'admin' ? 'customer' : body.role);
    if (body.role === 'admin' && user.role !== 'admin') {
      deps.db.prepare("UPDATE users SET role='admin' WHERE id=?").run(user.id);
      user.role = 'admin';
    }
    return issue(deps, reply, user);
  });

  app.post('/auth/logout', async (req, reply) => {
    if (req.sessionToken) deleteSession(deps.db, req.sessionToken);
    reply.clearCookie('sid', { path: '/' });
    return { ok: true };
  });

  app.get('/me', { preHandler: requireRole('customer', 'driver', 'admin') }, async (req) => ({ user: me(req) }));
}
