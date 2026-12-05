import type { FastifyInstance } from 'fastify';
import type { Deps } from '../app.ts';
import { requireRole } from '../auth/plugin.ts';
import { getSettings, updateSettings } from '../settings/store.ts';

export function settingsRoutes(app: FastifyInstance, deps: Deps) {
  app.get('/settings/public', async () => {
    const s = getSettings(deps.db);
    return {
      hourlyRatePaise: s.hourlyRatePaise,
      nightSurchargePerHourPaise: s.nightSurchargePerHourPaise,
      nightStartHour: s.nightStartHour,
      nightEndHour: s.nightEndHour,
      minHours: s.minHours,
    };
  });
  app.get('/admin/settings', { preHandler: requireRole('admin') }, async () => getSettings(deps.db));
  app.patch('/admin/settings', { preHandler: requireRole('admin') }, async (req) => updateSettings(deps.db, req.body ?? {}));
}
