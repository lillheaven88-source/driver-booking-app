import { createHmac } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { createBooking, customerWithCar, loginAs, makeTestApp, mockPay, requestedBooking } from './helpers.ts';

const getB = async (app: any, h: any, id: string) => (await app.inject({ method: 'GET', url: `/bookings/${id}`, headers: h })).json();

describe('bookings', () => {
  test('create returns pending_payment with upfront price and an order', async () => {
    const { app, db } = await makeTestApp();
    const c = await customerWithCar(app, db);
    const res = await createBooking(app, c);
    expect(res.statusCode).toBe(200);
    const { booking, order } = res.json();
    expect(booking.state).toBe('pending_payment');
    expect(booking.upfrontPaise).toBe(40000);
    expect(order).toMatchObject({ amountPaise: 40000, mode: 'mock', keyId: null });
  });

  test('hours below minimum is 400', async () => {
    const { app, db } = await makeTestApp();
    const c = await customerWithCar(app, db);
    expect((await createBooking(app, c, { hours: 1 })).statusCode).toBe(400);
  });

  test('pickup outside Bangalore is rejected', async () => {
    const { app, db } = await makeTestApp();
    const c = await customerWithCar(app, db);
    const res = await createBooking(app, c, { lat: 12.2958, lng: 76.6394 });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('outside_service_area');
  });

  test('mock payment moves to requested and starts matching once', async () => {
    const { app, db, matcher } = await makeTestApp();
    const { c, booking } = await requestedBooking(app, db);
    expect((await getB(app, c.h, booking.id)).state).toBe('requested');
    expect(matcher.starts).toEqual([{ bookingId: booking.id, exclude: [] }]);
  });

  test('verify endpoint and webhook for the same order confirm only once', async () => {
    const { app, db, matcher } = await makeTestApp();
    const c = await customerWithCar(app, db);
    const { booking, order } = (await createBooking(app, c)).json();
    const v = await app.inject({ method: 'POST', url: '/payments/verify', headers: c.h, payload: { orderId: order.orderId, paymentId: 'pay_1', signature: 'mock_sig' } });
    expect(v.statusCode).toBe(200);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: order.orderId } } } });
    for (let i = 0; i < 2; i++) {
      const w = await app.inject({ method: 'POST', url: '/payments/webhook', headers: { 'content-type': 'application/json', 'x-razorpay-signature': 'mock_webhook' }, payload: body });
      expect(w.statusCode).toBe(200);
    }
    expect(matcher.starts).toHaveLength(1);
    const events = db.prepare("SELECT count(*) n FROM booking_events WHERE booking_id=? AND state='requested'").get(booking.id);
    expect(events).toEqual({ n: 1 });
  });

  test('bad checkout signature is 400', async () => {
    const { app, db } = await makeTestApp();
    const c = await customerWithCar(app, db);
    const { order } = (await createBooking(app, c)).json();
    const v = await app.inject({ method: 'POST', url: '/payments/verify', headers: c.h, payload: { orderId: order.orderId, paymentId: 'pay_1', signature: 'nope' } });
    expect(v.statusCode).toBe(400);
  });

  test('webhook with bad signature is 400', async () => {
    const { app } = await makeTestApp();
    const w = await app.inject({ method: 'POST', url: '/payments/webhook', headers: { 'content-type': 'application/json', 'x-razorpay-signature': 'bad' }, payload: '{}' });
    expect(w.statusCode).toBe(400);
  });

  test('cancel a requested booking refunds in full and stops matching', async () => {
    const { app, db, payments, matcher } = await makeTestApp();
    const { c, booking } = await requestedBooking(app, db);
    const res = await app.inject({ method: 'POST', url: `/bookings/${booking.id}/cancel`, headers: c.h });
    expect(res.statusCode).toBe(200);
    expect(res.json().state).toBe('cancelled');
    expect(payments.refunds).toEqual([{ paymentId: 'pay_mock_1', amountPaise: 40000 }]);
    expect(matcher.stops).toContain(booking.id);
  });

  test('cancel twice refunds once', async () => {
    const { app, db, payments } = await makeTestApp();
    const { c, booking } = await requestedBooking(app, db);
    await app.inject({ method: 'POST', url: `/bookings/${booking.id}/cancel`, headers: c.h });
    const again = await app.inject({ method: 'POST', url: `/bookings/${booking.id}/cancel`, headers: c.h });
    expect(again.statusCode).toBe(409);
    expect(payments.refunds).toHaveLength(1);
  });

  test('cannot cancel a trip in progress', async () => {
    const { app, db } = await makeTestApp();
    const { c, booking } = await requestedBooking(app, db);
    db.prepare("UPDATE bookings SET state='in_progress' WHERE id=?").run(booking.id);
    expect((await app.inject({ method: 'POST', url: `/bookings/${booking.id}/cancel`, headers: c.h })).statusCode).toBe(409);
  });

  test("another customer's booking is 404", async () => {
    const { app, db } = await makeTestApp();
    const { booking } = await requestedBooking(app, db);
    const other = await customerWithCar(app, db);
    expect((await app.inject({ method: 'GET', url: `/bookings/${booking.id}`, headers: other.h })).statusCode).toBe(404);
  });

  test('customer sees otp; assigned driver does not', async () => {
    const { app, db } = await makeTestApp();
    const { c, booking } = await requestedBooking(app, db);
    expect((await getB(app, c.h, booking.id)).otp).toMatch(/^\d{4}$/);
    const d = await loginAs(app, 'driver');
    db.prepare("UPDATE bookings SET state='assigned', driver_id=? WHERE id=?").run(d.user.id, booking.id);
    const dv = await getB(app, d.h, booking.id);
    expect(dv.id).toBe(booking.id);
    expect(dv.otp).toBeUndefined();
  });

  test('second booking while one is active is 409', async () => {
    const { app, db } = await makeTestApp();
    const { c } = await requestedBooking(app, db);
    const res = await createBooking(app, c);
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('active_booking');
  });

  test('a new booking replaces an abandoned unpaid one', async () => {
    const { app, db } = await makeTestApp();
    const c = await customerWithCar(app, db);
    const first = (await createBooking(app, c)).json().booking;
    expect((await createBooking(app, c)).statusCode).toBe(200);
    expect((await getB(app, c.h, first.id)).state).toBe('cancelled');
  });

  test('paying for a booking that was cancelled meanwhile refunds it', async () => {
    const { app, db, payments, matcher } = await makeTestApp();
    const c = await customerWithCar(app, db);
    const { booking, order } = (await createBooking(app, c)).json();
    await app.inject({ method: 'POST', url: `/bookings/${booking.id}/cancel`, headers: c.h });
    await mockPay(app, c.h, order.orderId);
    expect(matcher.starts).toHaveLength(0);
    expect(payments.refunds).toHaveLength(1);
  });

  test('mock-pay is unavailable with the real gateway', async () => {
    const { app } = await makeTestApp({ config: { nodeEnv: 'production', razorpayKeyId: 'k', razorpayKeySecret: 's' } });
    const res = await app.inject({ method: 'POST', url: '/payments/mock-pay', payload: { orderId: 'x' } });
    expect(res.statusCode).toBe(404);
    void createHmac;
  });

  test('booking list is newest first', async () => {
    const { app, db, clock } = await makeTestApp();
    const c = await customerWithCar(app, db);
    const a = (await createBooking(app, c)).json().booking;
    clock.advance(1000);
    const b = (await createBooking(app, c)).json().booking;
    const list = (await app.inject({ method: 'GET', url: '/bookings', headers: c.h })).json();
    expect(list.map((x: any) => x.id)).toEqual([b.id, a.id]);
  });
});
