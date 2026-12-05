import { describe, expect, test } from 'vitest';
import { recoverOnBoot } from '../src/recovery.ts';
import { updateLocation } from '../src/drivers/presence.ts';
import { approvedDriver, assignedBooking, createBooking, customerWithCar, JPEG, loginAs, makeTestApp, multipartFile, requestedBooking } from './helpers.ts';

const get = (app: any, h: any, url: string) => app.inject({ method: 'GET', url, headers: h });
const post = (app: any, h: any, url: string, payload?: any) => app.inject({ method: 'POST', url, headers: h, payload });

describe('api additions for web apps', () => {
  test('GET /config/public', async () => {
    const t = await makeTestApp();
    expect((await t.app.inject({ method: 'GET', url: '/config/public' })).json()).toEqual({
      googleClientId: null, devTools: true, paymentsMode: 'mock', razorpayKeyId: null,
    });
  });

  test('customer booking view includes pricing; driver view does not', async () => {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    expect((await get(t.app, a.c.h, `/bookings/${a.booking.id}`)).json().pricing.hourlyRatePaise).toBe(20000);
    expect((await get(t.app, a.d.h, `/bookings/${a.booking.id}`)).json().pricing).toBeUndefined();
  });

  test('GET /bookings/:id/pay returns the existing order, 409 once paid', async () => {
    const t = await makeTestApp();
    const c = await customerWithCar(t.app, t.db);
    const { booking, order } = (await createBooking(t.app, c)).json();
    const again = await get(t.app, c.h, `/bookings/${booking.id}/pay`);
    expect(again.json()).toMatchObject({ orderId: order.orderId, amountPaise: 40000, mode: 'mock' });
    await post(t.app, c.h, '/payments/mock-pay', { orderId: order.orderId });
    expect((await get(t.app, c.h, `/bookings/${booking.id}/pay`)).statusCode).toBe(409);
  });

  test('wrong OTP reports tries left', async () => {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    const base = `/driver/bookings/${a.booking.id}`;
    await post(t.app, a.d.h, `${base}/arrived`);
    const wrong = a.otp === '0000' ? '1111' : '0000';
    expect((await post(t.app, a.d.h, `${base}/start`, { otp: wrong })).json()).toMatchObject({ code: 'wrong_otp', triesLeft: 4 });
    expect((await post(t.app, a.d.h, `${base}/start`, { otp: wrong })).json().triesLeft).toBe(3);
  });

  test('admin booking detail shows refund status and id', async () => {
    const t = await makeTestApp();
    const { c, booking } = await requestedBooking(t.app, t.db);
    await post(t.app, c.h, `/bookings/${booking.id}/cancel`);
    const adm = await loginAs(t.app, 'admin');
    const r = (await get(t.app, adm.h, `/admin/bookings/${booking.id}`)).json().refunds[0];
    expect(r).toMatchObject({ status: 'done', amountPaise: 40000, id: expect.stringMatching(/^rfd_/) });
  });

  test('failed refund shows status failed', async () => {
    const t = await makeTestApp();
    const { c, booking } = await requestedBooking(t.app, t.db);
    t.payments.refund = async () => { throw new Error('gateway down'); };
    await post(t.app, c.h, `/bookings/${booking.id}/cancel`);
    const adm = await loginAs(t.app, 'admin');
    expect((await get(t.app, adm.h, `/admin/bookings/${booking.id}`)).json().refunds[0].status).toBe('failed');
  });

  test('refund_unconfirmed alert carries bookingId', async () => {
    const t = await makeTestApp();
    const { c, booking } = await requestedBooking(t.app, t.db);
    t.payments.refund = () => new Promise(() => {});
    void post(t.app, c.h, `/bookings/${booking.id}/cancel`);
    await new Promise((r) => setTimeout(r, 20));
    await recoverOnBoot(t.deps, t.app.services);
    const alert = t.notifier.of('adminAlert').find((a: any[]) => a[0] === 'refund_unconfirmed');
    expect(alert![1].bookingId).toBe(booking.id);
  });

  test('every location ping is reported as driver presence', async () => {
    const t = await makeTestApp();
    const d = await approvedDriver(t.app, t.db);
    updateLocation(t.deps, d.user.id, 12.97, 77.6);
    expect(t.notifier.of('driverPresence')).toEqual([[d.user.id, 12.97, 77.6]]);
  });

  test('rejected driver re-uploading goes back to pending approval, marked resubmitted', async () => {
    const t = await makeTestApp();
    const d = await approvedDriver(t.app, t.db);
    t.db.prepare("UPDATE driver_profiles SET approval_status='rejected', reject_reason='blurry', rejected_at=? WHERE user_id=?").run(t.clock.now(), d.user.id);
    const mp = multipartFile(JPEG, 'p.jpg', 'image/jpeg');
    await t.app.inject({ method: 'POST', url: '/driver/documents/photo', headers: { ...d.h, ...mp.headers }, payload: mp.payload });
    const p = (await get(t.app, d.h, '/driver/profile')).json();
    expect(p).toMatchObject({ approvalStatus: 'pending_approval', rejectReason: null });
    const adm = await loginAs(t.app, 'admin');
    const row = (await get(t.app, adm.h, '/admin/drivers?status=pending_approval')).json().find((x: any) => x.id === d.user.id);
    expect(row.resubmitted).toBe(1);
    await post(t.app, adm.h, `/admin/drivers/${d.user.id}/approve`);
    expect(t.db.prepare('SELECT resubmitted FROM driver_profiles WHERE user_id=?').get(d.user.id)).toEqual({ resubmitted: 0 });
  });

  test('customer sees the assigned driver photo only during the booking', async () => {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    const res = await get(t.app, a.c.h, `/bookings/${a.booking.id}/driver-photo`);
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(JPEG)).toBe(true);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(t.db.prepare('SELECT count(*) n FROM doc_access_log WHERE admin_id=?').get(a.c.user.id)).toEqual({ n: 1 });
    const other = await customerWithCar(t.app, t.db);
    expect((await get(t.app, other.h, `/bookings/${a.booking.id}/driver-photo`)).statusCode).toBe(404);
    t.db.prepare("UPDATE bookings SET state='completed' WHERE id=?").run(a.booking.id);
    expect((await get(t.app, a.c.h, `/bookings/${a.booking.id}/driver-photo`)).statusCode).toBe(404);
  });
});
