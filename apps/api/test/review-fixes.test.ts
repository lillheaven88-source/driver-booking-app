import { describe, expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { RazorpayGateway } from '../src/payments/razorpay.ts';
import { recoverOnBoot } from '../src/recovery.ts';
import { assignedBooking, createBooking, customerWithCar, loginAs, makeTestApp, MG_ROAD, mockPay, north, onlineDriver, requestedBooking } from './helpers.ts';

const H = 3600_000;
const post = (app: any, h: any, url: string, payload?: any) => app.inject({ method: 'POST', url, headers: h, payload });

describe('review fixes', () => {
  test('restart expires pending offers so those drivers get offers again', async () => {
    const t = await makeTestApp({ deps: { matcher: undefined } });
    const d = await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    await requestedBooking(t.app, t.db);
    expect(t.notifier.of('offerNew')).toHaveLength(1);
    t.app.services.engine!.stop((t.db.prepare('SELECT id FROM bookings').get() as any).id);
    await recoverOnBoot(t.deps, t.app.services);
    expect(t.db.prepare("SELECT count(*) n FROM booking_offers WHERE status='pending'").get()).toEqual({ n: 0 });
    await requestedBooking(t.app, t.db);
    expect(t.notifier.of('offerNew').map((a: any[]) => a[0])).toEqual([d.user.id, d.user.id]);
  });

  test('a pending offer on a non-requested booking does not block the driver', async () => {
    const t = await makeTestApp({ deps: { matcher: undefined } });
    const d = await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    const first = await requestedBooking(t.app, t.db);
    t.app.services.engine!.stop(first.booking.id);
    t.db.prepare("UPDATE bookings SET state='unmatched' WHERE id=?").run(first.booking.id);
    await requestedBooking(t.app, t.db);
    expect(t.notifier.of('offerNew').map((a: any[]) => a[0])).toEqual([d.user.id, d.user.id]);
  });

  test('unknown or missing NODE_ENV is treated as production', () => {
    const key = { DOCS_ENC_KEY: 'c'.repeat(64) };
    expect(loadConfig({ ...key }).nodeEnv).toBe('production');
    expect(loadConfig({ ...key, NODE_ENV: 'prod' }).nodeEnv).toBe('production');
    expect(loadConfig({ ...key, NODE_ENV: 'development' }).nodeEnv).toBe('development');
  });

  test('dev-login and mock-pay are off whenever a real gateway is configured', async () => {
    const rp = new RazorpayGateway('k', 's', 'w');
    const t = await makeTestApp({ config: { nodeEnv: 'development' }, deps: { payments: rp } });
    const r = await t.app.inject({ method: 'POST', url: '/auth/dev-login', payload: { email: 'x@x.com', role: 'admin' } });
    expect(r.statusCode).toBe(404);
  });

  async function awaitingExtra() {
    const t = await makeTestApp();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    const base = `/driver/bookings/${a.booking.id}`;
    await post(t.app, a.d.h, `${base}/arrived`);
    await post(t.app, a.d.h, `${base}/start`, { otp: a.otp });
    const startedAt = t.clock.now();
    t.clock.advance(3 * H);
    await post(t.app, a.d.h, `${base}/end`);
    const order = (await post(t.app, a.c.h, `/bookings/${a.booking.id}/pay-extra`)).json();
    const adm = await loginAs(t.app, 'admin');
    return { ...t, ...a, order, adm, startedAt };
  }

  test('paying an extra order after ops waived it refunds that payment and alerts', async () => {
    const t = await awaitingExtra();
    await post(t.app, t.adm.h, `/admin/bookings/${t.booking.id}/waive-extra`);
    await mockPay(t.app, t.c.h, t.order.orderId);
    expect(t.payments.refunds.at(-1)).toEqual({ paymentId: 'pay_mock_2', amountPaise: 20000 });
    expect(t.notifier.of('adminAlert').map((x: any) => x[0])).toContain('stale_extra_payment_refunded');
  });

  test('paying an outdated extra order after an end-time change refunds it; booking still owes the new amount', async () => {
    const t = await awaitingExtra();
    await post(t.app, t.adm.h, `/admin/bookings/${t.booking.id}/adjust-end`, { endedAt: t.startedAt + 2.5 * H });
    await mockPay(t.app, t.c.h, t.order.orderId);
    expect(t.payments.refunds.at(-1)).toEqual({ paymentId: 'pay_mock_2', amountPaise: 20000 });
    const b = t.db.prepare('SELECT state, extra_due_paise FROM bookings WHERE id=?').get(t.booking.id);
    expect(b).toEqual({ state: 'awaiting_payment', extra_due_paise: 10000 });
  });

  test('refunds left pending by a crash are flagged on boot and can be retried by ops', async () => {
    const t = await makeTestApp();
    const { c, booking } = await requestedBooking(t.app, t.db);
    t.payments.refund = async () => new Promise(() => {}); // gateway call never returns (process "dies")
    void post(t.app, c.h, `/bookings/${booking.id}/cancel`);
    await new Promise((r) => setTimeout(r, 20));
    const fresh = await makeTestApp();
    // Simulate a reboot over the same database
    const deps = { ...t.deps, payments: fresh.payments, notifier: fresh.notifier };
    const services = t.app.services;
    await recoverOnBoot(deps as any, services);
    const row = t.db.prepare('SELECT id, refund_id FROM refunds').get() as any;
    expect(row.refund_id).toBe('failed');
    expect(fresh.notifier.of('adminAlert').map((x: any) => x[0])).toContain('refund_unconfirmed');
    t.payments.refund = async () => ({ refundId: 'rfnd_retry_1' });
    const adm = await loginAs(t.app, 'admin');
    const r = await post(t.app, adm.h, `/admin/refunds/${row.id}/retry`);
    expect(r.statusCode).toBe(200);
    expect(t.db.prepare('SELECT refund_id FROM refunds WHERE id=?').get(row.id)).toEqual({ refund_id: 'rfnd_retry_1' });
    expect((await post(t.app, adm.h, `/admin/refunds/${row.id}/retry`)).statusCode).toBe(409);
  });

  test('razorpay orders request automatic capture', async () => {
    const calls: any[] = [];
    const fakeClient = { orders: { create: async (o: any) => (calls.push(o), { id: 'order_x' }) }, payments: { refund: async () => ({ id: 'r' }) } };
    const g = new RazorpayGateway('k', 's', 'w', fakeClient as any);
    await g.createOrder(40000, 'bkg_1');
    expect(calls[0]).toMatchObject({ amount: 40000, currency: 'INR', receipt: 'bkg_1', payment_capture: true });
  });

  void createBooking; void customerWithCar;
});
