import type { Deps, Services } from './app.ts';
import { transition } from './bookings/repo.ts';

/**
 * Run before the server accepts traffic.
 * - Matching timers live in memory, so bookings caught mid-matching are marked unmatched and refunded (spec §9),
 *   and their pending offers are expired so those drivers can receive offers again.
 * - Refunds whose gateway call never returned (crash) are marked failed and raised to ops for retry.
 */
export async function recoverOnBoot(deps: Deps, services: Services): Promise<number> {
  const { db, clock, notifier } = deps;
  db.prepare("UPDATE booking_offers SET status = 'expired' WHERE status = 'pending'").run();

  const stuck = db.prepare(`SELECT r.id, r.payment_id, r.amount_paise, p.booking_id FROM refunds r
     LEFT JOIN payments p ON p.payment_id = r.payment_id WHERE r.refund_id = 'pending'`).all() as {
    id: string;
    payment_id: string;
    amount_paise: number;
    booking_id: string | null;
  }[];
  for (const r of stuck) {
    db.prepare("UPDATE refunds SET refund_id = 'failed' WHERE id = ?").run(r.id);
    notifier.adminAlert('refund_unconfirmed', { refundRowId: r.id, bookingId: r.booking_id, paymentId: r.payment_id, amountPaise: r.amount_paise });
  }

  const rows = db.prepare("SELECT id FROM bookings WHERE state = 'requested'").all() as { id: string }[];
  let n = 0;
  for (const r of rows) {
    const b = transition(db, clock, notifier, r.id, ['requested'], 'unmatched', null, {}, 'server_restart');
    if (!b) continue;
    n++;
    await services.bookings.refundUpfront(r.id);
  }
  return n;
}
