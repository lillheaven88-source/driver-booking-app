import { expect, test } from 'vitest';
import { recoverOnBoot } from '../src/recovery.ts';
import { makeTestApp, requestedBooking } from './helpers.ts';

test('requested bookings become unmatched and are refunded on boot', async () => {
  const t = await makeTestApp();
  const a = await requestedBooking(t.app, t.db);
  const b = await requestedBooking(t.app, t.db);
  expect(await recoverOnBoot(t.deps, t.app.services)).toBe(2);
  for (const id of [a.booking.id, b.booking.id]) {
    expect(t.db.prepare('SELECT state FROM bookings WHERE id=?').get(id)).toEqual({ state: 'unmatched' });
  }
  expect(t.payments.refunds).toHaveLength(2);
  const note = t.db.prepare("SELECT note FROM booking_events WHERE booking_id=? AND state='unmatched'").get(a.booking.id);
  expect(note).toEqual({ note: 'server_restart' });
});

test('recovery leaves other states alone', async () => {
  const t = await makeTestApp();
  const a = await requestedBooking(t.app, t.db);
  t.db.prepare("UPDATE bookings SET state='in_progress' WHERE id=?").run(a.booking.id);
  expect(await recoverOnBoot(t.deps, t.app.services)).toBe(0);
});
