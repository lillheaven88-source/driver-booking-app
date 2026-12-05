import type { Deps, Services } from './app.ts';
import { transition } from './bookings/repo.ts';

/**
 * Matching timers live in memory, so bookings caught mid-matching by a restart can't be resumed reliably.
 * Mark them unmatched and refund (spec §9).
 */
export async function recoverOnBoot(deps: Deps, services: Services): Promise<number> {
  const rows = deps.db.prepare("SELECT id FROM bookings WHERE state = 'requested'").all() as { id: string }[];
  let n = 0;
  for (const r of rows) {
    const b = transition(deps.db, deps.clock, deps.notifier, r.id, ['requested'], 'unmatched', null, {}, 'server_restart');
    if (!b) continue;
    n++;
    await services.bookings.refundUpfront(r.id);
  }
  return n;
}
