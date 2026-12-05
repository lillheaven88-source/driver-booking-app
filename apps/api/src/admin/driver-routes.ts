import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app.ts';
import { me, requireRole } from '../auth/plugin.ts';
import { listDocuments, readDocument } from '../drivers/docs-store.ts';
import { getProfileRow, isComplete, profileView } from '../drivers/profile.ts';
import { conflict, notFound } from '../lib/errors.ts';
import { getUser } from '../users/repo.ts';

export function adminDriverRoutes(app: FastifyInstance, deps: Deps) {
  const pre = requireRole('admin');
  const load = (id: string) => {
    const user = getUser(deps.db, id);
    const row = getProfileRow(deps.db, id);
    if (!user || !row) throw notFound('driver_not_found');
    return { user, row };
  };

  app.get<{ Querystring: { status?: string } }>('/admin/drivers', { preHandler: pre }, async (req) => {
    const rows = deps.db
      .prepare(
        `SELECT u.id, u.name, u.email, u.phone, u.status, p.approval_status AS approvalStatus, p.online, p.dropouts, p.resubmitted
         FROM users u JOIN driver_profiles p ON p.user_id = u.id
         WHERE (? IS NULL OR p.approval_status = ?) ORDER BY u.created_at DESC`,
      )
      .all(req.query.status ?? null, req.query.status ?? null);
    return rows;
  });

  app.get<{ Params: { id: string } }>('/admin/drivers/:id', { preHandler: pre }, async (req) => {
    const { user, row } = load(req.params.id);
    return { user, profile: profileView(deps.db, row), documents: listDocuments(deps, user.id) };
  });

  app.get<{ Params: { docId: string } }>('/admin/documents/:docId', { preHandler: pre }, async (req, reply) => {
    const doc = readDocument(deps, req.params.docId, me(req).id);
    reply.header('content-type', doc.mime).header('cache-control', 'no-store');
    return reply.send(doc.data);
  });

  app.post<{ Params: { id: string } }>('/admin/drivers/:id/approve', { preHandler: pre }, async (req) => {
    const { row } = load(req.params.id);
    if (!isComplete(deps.db, row)) throw conflict('profile_incomplete');
    deps.db
      .prepare("UPDATE driver_profiles SET approval_status='approved', reject_reason=NULL, rejected_at=NULL, resubmitted=0 WHERE user_id=?")
      .run(row.user_id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/admin/drivers/:id/reject', { preHandler: pre }, async (req) => {
    const { reason } = z.object({ reason: z.string().trim().min(1).max(500) }).parse(req.body);
    const { row } = load(req.params.id);
    deps.db
      .prepare("UPDATE driver_profiles SET approval_status='rejected', reject_reason=?, rejected_at=?, online=0, resubmitted=0 WHERE user_id=?")
      .run(reason, deps.clock.now(), row.user_id);
    return { ok: true };
  });

  for (const [action, status] of [['suspend', 'suspended'], ['unsuspend', 'active']] as const) {
    app.post<{ Params: { id: string } }>(`/admin/drivers/:id/${action}`, { preHandler: pre }, async (req) => {
      const { user } = load(req.params.id);
      deps.db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, user.id);
      if (status === 'suspended') {
        deps.db.prepare('UPDATE driver_profiles SET online = 0 WHERE user_id = ?').run(user.id);
      }
      return { ok: true };
    });
  }
}
