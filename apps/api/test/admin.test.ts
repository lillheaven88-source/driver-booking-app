import { describe, expect, test } from 'vitest';
import { assignedBooking, loginAs, makeTestApp, requestedBooking } from './helpers.ts';

const H = 3600_000;
const get = (app: any, h: any, url: string) => app.inject({ method: 'GET', url, headers: h });
const post = (app: any, h: any, url: string, payload?: any) => app.inject({ method: 'POST', url, headers: h, payload });

async function completedTrip() {
  const t = await makeTestApp();
  const a = await assignedBooking(t.app, t.db, t.clock.now());
  const base = `/driver/bookings/${a.booking.id}`;
  await post(t.app, a.d.h, `${base}/arrived`);
  await post(t.app, a.d.h, `${base}/start`, { otp: a.otp });
  t.clock.advance(2 * H);
  await post(t.app, a.d.h, `${base}/end`);
  const adm = await loginAs(t.app, 'admin');
  return { ...t, ...a, adm };
}

describe('admin operations', () => {
  test('booking list filters by state', async () => {
    const t = await makeTestApp();
    await requestedBooking(t.app, t.db);
    const adm = await loginAs(t.app, 'admin');
    expect((await get(t.app, adm.h, '/admin/bookings?state=requested')).json()).toHaveLength(1);
    expect((await get(t.app, adm.h, '/admin/bookings?state=completed')).json()).toHaveLength(0);
  });

  test('booking detail includes ordered events, payments and customer', async () => {
    const t = await completedTrip();
    const d = (await get(t.app, t.adm.h, `/admin/bookings/${t.booking.id}`)).json();
    expect(d.events.map((e: any) => e.state)).toEqual(['requested', 'arriving', 'in_progress', 'completed']);
    expect(d.payments).toHaveLength(1);
    expect(d.booking.customer.phone).toBe('+919876543210');
    expect(d.booking.otp).toMatch(/^\d{4}$/);
  });

  test('requeue sends an assigned booking back to matching without the driver', async () => {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    const adm = await loginAs(t.app, 'admin');
    expect((await post(t.app, adm.h, `/admin/bookings/${a.booking.id}/requeue`)).statusCode).toBe(200);
    expect(t.db.prepare('SELECT state FROM bookings WHERE id=?').get(a.booking.id)).toEqual({ state: 'requested' });
    expect(t.matcher.starts.at(-1)).toEqual({ bookingId: a.booking.id, exclude: [a.d.user.id] });
  });

  test('admin cancel refunds', async () => {
    const t = await makeTestApp();
    const { booking } = await requestedBooking(t.app, t.db);
    const adm = await loginAs(t.app, 'admin');
    expect((await post(t.app, adm.h, `/admin/bookings/${booking.id}/cancel`)).json().state).toBe('cancelled');
    expect(t.payments.refunds).toHaveLength(1);
  });

  test('payouts: owed after a trip, cleared by a payout, overpay rejected', async () => {
    const t = await completedTrip();
    const from = t.clock.now() - 24 * H;
    const to = t.clock.now() + H;
    const row = (await get(t.app, t.adm.h, `/admin/payouts?from=${from}&to=${to}`)).json()[0];
    expect(row).toMatchObject({ driverId: t.d.user.id, periodEarnedPaise: 32000, owedPaise: 32000 });
    expect((await post(t.app, t.adm.h, '/admin/payouts', { driverId: t.d.user.id, amountPaise: 32000, note: 'UPI week 49' })).statusCode).toBe(200);
    expect((await get(t.app, t.adm.h, `/admin/payouts?from=${from}&to=${to}`)).json()[0].owedPaise).toBe(0);
    expect((await post(t.app, t.adm.h, '/admin/payouts', { driverId: t.d.user.id, amountPaise: 1, note: 'x' })).statusCode).toBe(400);
  });

  test('online drivers list shows location and current booking state', async () => {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    const adm = await loginAs(t.app, 'admin');
    const list = (await get(t.app, adm.h, '/admin/drivers/online')).json();
    expect(list).toEqual([expect.objectContaining({ id: a.d.user.id, bookingState: 'assigned', lat: expect.any(Number) })]);
  });

  test('unpaid extras and payments lists', async () => {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    const base = `/driver/bookings/${a.booking.id}`;
    await post(t.app, a.d.h, `${base}/arrived`);
    await post(t.app, a.d.h, `${base}/start`, { otp: a.otp });
    t.clock.advance(3 * H);
    await post(t.app, a.d.h, `${base}/end`);
    const adm = await loginAs(t.app, 'admin');
    const unpaid = (await get(t.app, adm.h, '/admin/unpaid-extra')).json();
    expect(unpaid).toEqual([expect.objectContaining({ id: a.booking.id, extraDuePaise: 20000 })]);
    const pays = (await get(t.app, adm.h, `/admin/payments?from=0&to=${t.clock.now() + 1}`)).json();
    expect(pays[0]).toMatchObject({ kind: 'upfront', status: 'captured', amountPaise: 40000 });
  });

  test('every admin route rejects non-admins', async () => {
    const t = await makeTestApp();
    const c = await loginAs(t.app, 'customer');
    const routes: [string, string][] = [
      ['GET', '/admin/bookings'], ['GET', '/admin/bookings/x'], ['POST', '/admin/bookings/x/cancel'],
      ['POST', '/admin/bookings/x/requeue'], ['POST', '/admin/bookings/x/adjust-end'], ['POST', '/admin/bookings/x/waive-extra'],
      ['GET', '/admin/drivers/online'], ['GET', '/admin/payments'], ['GET', '/admin/unpaid-extra'],
      ['GET', '/admin/payouts'], ['POST', '/admin/payouts'], ['GET', '/admin/drivers'], ['GET', '/admin/settings'],
    ];
    for (const [method, url] of routes) {
      const r = await t.app.inject({ method, url, headers: c.h, payload: method === 'POST' ? {} : undefined });
      expect([method, url, r.statusCode]).toEqual([method, url, 403]);
    }
  });
});
