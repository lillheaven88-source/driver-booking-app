import { describe, expect, test } from 'vitest';
import { createBooking, customerWithCar, makeTestApp, MG_ROAD, mockPay, north, onlineDriver } from './helpers.ts';


async function setup() {
  const t = await makeTestApp({ deps: { matcher: undefined } });
  const tick = (ms: number) => t.timers.tick(ms);
  return { ...t, tick };
}

async function book(t: any, transmission = 'manual') {
  const c = await customerWithCar(t.app, t.db, transmission);
  const { booking, order } = (await createBooking(t.app, c)).json();
  await mockPay(t.app, c.h, order.orderId);
  return { c, booking };
}
const offeredTo = (t: any) => t.notifier.of('offerNew').map((a: any[]) => a[0]);
const accept = (t: any, h: any, id: string) => t.app.inject({ method: 'POST', url: `/driver/offers/${id}/accept`, headers: h });
const state = (t: any, id: string) => t.db.prepare('SELECT state, driver_id FROM bookings WHERE id=?').get(id);

describe('matching', () => {
  test('nearest five within 3 km get offers; 4 km driver only in round 2', async () => {
    const t = await setup();
    const near = [];
    for (let i = 0; i < 7; i++) near.push(await onlineDriver(t.app, t.db, north(MG_ROAD, 0.3 * (i + 1)), t.clock.now()));
    const far = await onlineDriver(t.app, t.db, north(MG_ROAD, 4), t.clock.now());
    await book(t);
    expect(offeredTo(t)).toEqual(near.slice(0, 5).map((d) => d.user.id));
    // keep everyone's location fresh across rounds
    t.db.prepare('UPDATE driver_profiles SET last_seen_at=?').run(t.clock.now() + 30_000);
    await t.tick(30_000);
    expect(offeredTo(t)).toContain(far.user.id);
    expect(offeredTo(t)).toContain(near[5]!.user.id);
  });

  test('automatic-only driver is not offered a manual car', async () => {
    const t = await setup();
    await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now(), ['automatic']);
    await book(t, 'manual');
    expect(offeredTo(t)).toEqual([]);
  });

  test('driver with a stale location is not offered', async () => {
    const t = await setup();
    await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now() - 3 * 60_000);
    await book(t);
    expect(offeredTo(t)).toEqual([]);
  });

  test('two accepts: first wins, second gets 409', async () => {
    const t = await setup();
    const a = await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    const b = await onlineDriver(t.app, t.db, north(MG_ROAD, 2), t.clock.now());
    const { booking } = await book(t);
    const [ra, rb] = await Promise.all([accept(t, a.h, booking.id), accept(t, b.h, booking.id)]);
    expect([ra.statusCode, rb.statusCode].sort()).toEqual([200, 409]);
    const winner = ra.statusCode === 200 ? a : b;
    expect(state(t, booking.id)).toEqual({ state: 'assigned', driver_id: winner.user.id });
  });

  test('accepting withdraws the other offers', async () => {
    const t = await setup();
    const a = await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    const b = await onlineDriver(t.app, t.db, north(MG_ROAD, 2), t.clock.now());
    const { booking } = await book(t);
    await accept(t, a.h, booking.id);
    expect(t.notifier.of('offerWithdrawn')).toEqual([[b.user.id, booking.id]]);
  });

  test('nobody accepts: unmatched after 120 s and refunded', async () => {
    const t = await setup();
    await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    const { booking } = await book(t);
    await t.tick(90_000);
    expect(state(t, booking.id).state).toBe('requested');
    await t.tick(30_000);
    expect(state(t, booking.id).state).toBe('unmatched');
    expect(t.payments.refunds).toEqual([{ paymentId: 'pay_mock_1', amountPaise: 40000 }]);
  });

  test('cancel then accept: accept is 409 and booking stays cancelled', async () => {
    const t = await setup();
    const a = await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    const { c, booking } = await book(t);
    await t.app.inject({ method: 'POST', url: `/bookings/${booking.id}/cancel`, headers: c.h });
    expect((await accept(t, a.h, booking.id)).statusCode).toBe(409);
    expect(state(t, booking.id)).toEqual({ state: 'cancelled', driver_id: null });
  });

  test('accept then cancel: cancelled, refunded, driver free for new offers', async () => {
    const t = await setup();
    const a = await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    const { c, booking } = await book(t);
    await accept(t, a.h, booking.id);
    await t.app.inject({ method: 'POST', url: `/bookings/${booking.id}/cancel`, headers: c.h });
    expect(state(t, booking.id)).toEqual({ state: 'cancelled', driver_id: null });
    expect(t.payments.refunds).toHaveLength(1);
    await book(t);
    expect(offeredTo(t).filter((id: string) => id === a.user.id)).toHaveLength(2);
  });

  test('excluded driver is never offered', async () => {
    const t = await setup();
    const a = await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    const { booking } = await book(t);
    t.notifier.calls.length = 0;
    t.db.prepare("UPDATE booking_offers SET status='expired'").run();
    t.app.services.matcher.stop(booking.id);
    t.app.services.matcher.start(booking.id, [a.user.id]);
    expect(offeredTo(t)).toEqual([]);
  });

  test('decline stops further offers to that driver for this booking', async () => {
    const t = await setup();
    const a = await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    const { booking } = await book(t);
    const r = await t.app.inject({ method: 'POST', url: `/driver/offers/${booking.id}/decline`, headers: a.h });
    expect(r.statusCode).toBe(200);
    t.db.prepare('UPDATE driver_profiles SET last_seen_at=?').run(t.clock.now() + 60_000);
    await t.tick(30_000);
    expect(offeredTo(t)).toEqual([a.user.id]);
  });

  test('driver with a pending offer elsewhere is not offered a second booking', async () => {
    const t = await setup();
    const a = await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    await book(t);
    await book(t);
    expect(offeredTo(t)).toEqual([a.user.id]);
  });

  test('GET /driver/offers lists the pending offer with earning', async () => {
    const t = await setup();
    const a = await onlineDriver(t.app, t.db, north(MG_ROAD, 1), t.clock.now());
    const { booking } = await book(t);
    const list = (await t.app.inject({ method: 'GET', url: '/driver/offers', headers: a.h })).json();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ bookingId: booking.id, hours: 2, transmission: 'manual', estimatedEarningPaise: 32000 });
    expect(list[0].distanceKm).toBeCloseTo(1, 1);
  });
});
