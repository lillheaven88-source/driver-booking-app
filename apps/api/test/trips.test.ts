import { describe, expect, test } from 'vitest';
import { driverBalance } from '../src/ledger/ledger.ts';
import { assignedBooking, createBooking, loginAs, makeTestApp, mockPay } from './helpers.ts';

const H = 3600_000;
const post = (app: any, h: any, url: string, payload?: any) => app.inject({ method: 'POST', url, headers: h, payload });
const st = (db: any, id: string) => (db.prepare('SELECT state FROM bookings WHERE id=?').get(id) as any).state;

async function inProgress() {
  const t = await makeTestApp();
  const a = await assignedBooking(t.app, t.db, t.clock.now());
  const base = `/driver/bookings/${a.booking.id}`;
  expect((await post(t.app, a.d.h, `${base}/arrived`)).statusCode).toBe(200);
  expect((await post(t.app, a.d.h, `${base}/start`, { otp: a.otp })).statusCode).toBe(200);
  return { ...t, ...a, base };
}

describe('trips', () => {
  test('happy path ending exactly at booked hours', async () => {
    const t = await inProgress();
    t.clock.advance(2 * H);
    const res = await post(t.app, t.d.h, `${t.base}/end`);
    expect(res.statusCode).toBe(200);
    expect(res.json().state).toBe('completed');
    expect(driverBalance(t.db, t.d.user.id)).toEqual({ earnedPaise: 32000, paidPaise: 0, owedPaise: 32000 });
  });

  test('wrong otp is 400; five wrong attempts lock with 429', async () => {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    const base = `/driver/bookings/${a.booking.id}`;
    await post(t.app, a.d.h, `${base}/arrived`);
    const wrong = a.otp === '0000' ? '1111' : '0000';
    for (let i = 0; i < 5; i++) expect((await post(t.app, a.d.h, `${base}/start`, { otp: wrong })).statusCode).toBe(400);
    expect((await post(t.app, a.d.h, `${base}/start`, { otp: a.otp })).statusCode).toBe(429);
    expect(t.notifier.of('adminAlert').map((x: any) => x[0])).toContain('otp_lockout');
  });

  test('cannot start before marking arrived', async () => {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    expect((await post(t.app, a.d.h, `/driver/bookings/${a.booking.id}/start`, { otp: a.otp })).statusCode).toBe(409);
  });

  test('overtime creates an extra charge; driver earning is guaranteed', async () => {
    const t = await inProgress();
    t.clock.advance(2 * H + 10 * 60_000);
    const res = (await post(t.app, t.d.h, `${t.base}/end`)).json();
    expect(res.state).toBe('awaiting_payment');
    expect(res.extraDuePaise).toBe(10000);
    expect(driverBalance(t.db, t.d.user.id).earnedPaise).toBe(40000);
  });

  test('paying the extra completes the booking', async () => {
    const t = await inProgress();
    t.clock.advance(2 * H + 10 * 60_000);
    await post(t.app, t.d.h, `${t.base}/end`);
    const order = (await post(t.app, t.c.h, `/bookings/${t.booking.id}/pay-extra`)).json();
    expect(order).toMatchObject({ amountPaise: 10000, mode: 'mock' });
    await mockPay(t.app, t.c.h, order.orderId);
    expect(st(t.db, t.booking.id)).toBe('completed');
  });

  test('customer can end the trip', async () => {
    const t = await inProgress();
    t.clock.advance(2 * H);
    expect((await post(t.app, t.c.h, `/bookings/${t.booking.id}/end`)).json().state).toBe('completed');
  });

  test('another driver cannot start or end the trip', async () => {
    const t = await inProgress();
    const other = await loginAs(t.app, 'driver');
    expect((await post(t.app, other.h, `${t.base}/end`)).statusCode).toBe(404);
  });

  test('admin waive completes and adjusts earning', async () => {
    const t = await inProgress();
    t.clock.advance(2 * H + 10 * 60_000);
    await post(t.app, t.d.h, `${t.base}/end`);
    const adm = await loginAs(t.app, 'admin');
    expect((await post(t.app, adm.h, `/admin/bookings/${t.booking.id}/waive-extra`)).statusCode).toBe(200);
    expect(st(t.db, t.booking.id)).toBe('completed');
    expect(driverBalance(t.db, t.d.user.id).earnedPaise).toBe(32000);
  });

  test('admin adjusting end time to booked hours removes the extra', async () => {
    const t = await inProgress();
    const startedAt = t.clock.now();
    t.clock.advance(2 * H + 40 * 60_000);
    await post(t.app, t.d.h, `${t.base}/end`);
    const adm = await loginAs(t.app, 'admin');
    const r = await post(t.app, adm.h, `/admin/bookings/${t.booking.id}/adjust-end`, { endedAt: startedAt + 2 * H });
    expect(r.statusCode).toBe(200);
    expect(st(t.db, t.booking.id)).toBe('completed');
    expect(driverBalance(t.db, t.d.user.id).earnedPaise).toBe(32000);
  });

  test('sweep auto-ends a trip at booked + 4 hours', async () => {
    const t = await inProgress();
    t.db.prepare('UPDATE driver_profiles SET last_seen_at=?').run(t.clock.now() + 10 * H);
    t.clock.advance(6 * H - 1);
    t.app.services.trips.sweep();
    expect(st(t.db, t.booking.id)).toBe('in_progress');
    t.clock.advance(1);
    t.app.services.trips.sweep();
    expect(st(t.db, t.booking.id)).toBe('awaiting_payment');
    expect(t.notifier.of('adminAlert').map((x: any) => x[0])).toContain('auto_end');
  });

  test('driver dropout returns the booking to matching, excluding them', async () => {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    const r = await post(t.app, a.d.h, `/driver/bookings/${a.booking.id}/dropout`, { reason: 'flat tyre' });
    expect(r.statusCode).toBe(200);
    expect(st(t.db, a.booking.id)).toBe('requested');
    expect(t.matcher.starts.at(-1)).toEqual({ bookingId: a.booking.id, exclude: [a.d.user.id] });
    expect(t.db.prepare('SELECT dropouts FROM driver_profiles WHERE user_id=?').get(a.d.user.id)).toEqual({ dropouts: 1 });
  });

  test('cannot drop out after the trip started', async () => {
    const t = await inProgress();
    expect((await post(t.app, t.d.h, `${t.base}/dropout`, { reason: 'x' })).statusCode).toBe(409);
  });

  test('sweep auto-drops a silent driver on an assigned booking', async () => {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    t.clock.advance(6 * 60_000);
    t.app.services.trips.sweep();
    expect(st(t.db, a.booking.id)).toBe('requested');
    expect(t.db.prepare('SELECT online FROM driver_profiles WHERE user_id=?').get(a.d.user.id)).toEqual({ online: 0 });
  });

  test('a new booking while extra charges are unpaid is 409', async () => {
    const t = await inProgress();
    t.clock.advance(3 * H);
    await post(t.app, t.d.h, `${t.base}/end`);
    const res = await createBooking(t.app, t.c);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('unpaid_extra');
  });

  test('driver current booking and earnings endpoints', async () => {
    const t = await inProgress();
    const cur = (await t.app.inject({ method: 'GET', url: '/driver/bookings/current', headers: t.d.h })).json();
    expect(cur.id).toBe(t.booking.id);
    expect(cur.customer.phone).toBe('+919876543210');
    t.clock.advance(2 * H);
    await post(t.app, t.d.h, `${t.base}/end`);
    const e = (await t.app.inject({ method: 'GET', url: '/driver/earnings', headers: t.d.h })).json();
    expect(e.balance.owedPaise).toBe(32000);
    expect(e.entries).toHaveLength(1);
  });
});
