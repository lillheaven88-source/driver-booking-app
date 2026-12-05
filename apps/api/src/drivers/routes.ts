import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Deps } from '../app.ts';
import { me, requireRole } from '../auth/plugin.ts';
import { badRequest } from '../lib/errors.ts';
import { requireVerifiedPhone } from '../users/routes.ts';
import { DOC_KINDS, saveDocument, type DocKind } from './docs-store.ts';
import { setOnline } from './presence.ts';
import { getProfileRow, profileView, refreshCompleteness } from './profile.ts';

const ALLOWED_MIME = ['image/jpeg', 'image/png', 'image/webp'];

const ProfileBody = z.object({
  licenceNo: z.string().trim().min(5).max(20),
  transmissions: z.array(z.enum(['manual', 'automatic'])).min(1),
});

export function driverRoutes(app: FastifyInstance, deps: Deps) {
  const pre = [requireRole('driver'), requireVerifiedPhone];

  app.get('/driver/profile', { preHandler: requireRole('driver') }, async (req) =>
    profileView(deps.db, getProfileRow(deps.db, me(req).id)!),
  );

  app.put('/driver/profile', { preHandler: pre }, async (req) => {
    const b = ProfileBody.parse(req.body);
    const id = me(req).id;
    deps.db
      .prepare('UPDATE driver_profiles SET licence_no = ?, transmissions = ? WHERE user_id = ?')
      .run(b.licenceNo.toUpperCase(), [...new Set(b.transmissions)].join(','), id);
    refreshCompleteness(deps.db, id);
    return profileView(deps.db, getProfileRow(deps.db, id)!);
  });

  app.post<{ Params: { kind: string } }>('/driver/documents/:kind', { preHandler: pre }, async (req) => {
    const kind = req.params.kind as DocKind;
    if (!DOC_KINDS.includes(kind)) throw badRequest('invalid_document_kind');
    const file = await req.file();
    if (!file) throw badRequest('file_required');
    if (!ALLOWED_MIME.includes(file.mimetype)) throw badRequest('unsupported_file_type');
    let buf: Buffer;
    try {
      buf = await file.toBuffer();
    } catch {
      throw badRequest('file_too_large');
    }
    const id = me(req).id;
    saveDocument(deps, id, kind, file.mimetype, buf);
    refreshCompleteness(deps.db, id);
    return profileView(deps.db, getProfileRow(deps.db, id)!);
  });

  const OnlineBody = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).partial();
  app.post('/driver/online', { preHandler: requireRole('driver') }, async (req) => {
    const b = OnlineBody.parse(req.body ?? {});
    setOnline(deps, me(req).id, true, b.lat != null && b.lng != null ? { lat: b.lat, lng: b.lng } : undefined);
    return { online: true };
  });
  app.post('/driver/offline', { preHandler: requireRole('driver') }, async (req) => {
    setOnline(deps, me(req).id, false);
    return { online: false };
  });
}
