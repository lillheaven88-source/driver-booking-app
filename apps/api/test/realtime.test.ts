import { afterEach, describe, expect, test } from 'vitest';
import { io as connect, type Socket } from 'socket.io-client';
import { attachRealtime } from '../src/realtime/io.ts';
import { RelayNotifier } from '../src/realtime/notifier.ts';
import { assignedBooking, loginAs, makeTestApp, requestedBooking } from './helpers.ts';

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!();
});

async function setup() {
  const relay = new RelayNotifier();
  const t = await makeTestApp({ deps: { notifier: relay } });
  await t.app.listen({ port: 0, host: '127.0.0.1' });
  const rt = attachRealtime(t.app.server, t.deps);
  relay.target = rt.notifier;
  const port = (t.app.server.address() as { port: number }).port;
  cleanups.push(async () => {
    rt.io.close();
    await t.app.close();
  });
  const sock = (token?: string) => {
    const s = connect(`http://127.0.0.1:${port}`, { auth: token ? { token } : {}, transports: ['websocket'], reconnection: false });
    cleanups.push(() => void s.close());
    return s;
  };
  return { ...t, sock };
}

const connected = (s: Socket) =>
  new Promise<void>((res, rej) => {
    s.on('connect', () => res());
    s.on('connect_error', (e) => rej(e));
  });
const next = <T = any>(s: Socket, ev: string) => new Promise<T>((res) => s.once(ev, res));

describe('realtime', () => {
  test('unauthenticated socket is rejected', async () => {
    const t = await setup();
    await expect(connected(t.sock())).rejects.toThrow(/unauthorized/);
  });

  test('customer receives booking:update when the booking changes', async () => {
    const t = await setup();
    const { c, booking } = await requestedBooking(t.app, t.db);
    const s = t.sock(c.token);
    await connected(s);
    const got = next(s, 'booking:update');
    await t.app.inject({ method: 'POST', url: `/bookings/${booking.id}/cancel`, headers: c.h });
    expect(await got).toMatchObject({ id: booking.id, state: 'cancelled' });
  });

  test('assigned driver is told when the customer cancels', async () => {
    const t = await setup();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    const s = t.sock(a.d.token);
    await connected(s);
    const got = next(s, 'booking:update');
    await t.app.inject({ method: 'POST', url: `/bookings/${a.booking.id}/cancel`, headers: a.c.h });
    const b = await got;
    expect(b).toMatchObject({ id: a.booking.id, state: 'cancelled' });
    expect(b.otp).toBeUndefined();
  });

  test('driver location reaches the assigned customer', async () => {
    const t = await setup();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    const cs = t.sock(a.c.token);
    const ds = t.sock(a.d.token);
    await Promise.all([connected(cs), connected(ds)]);
    const got = next(cs, 'driver:location');
    ds.emit('driver:location', { lat: 12.97, lng: 77.6 });
    expect(await got).toEqual({ bookingId: a.booking.id, lat: 12.97, lng: 77.6 });
    expect(t.db.prepare('SELECT last_lat FROM driver_profiles WHERE user_id=?').get(a.d.user.id)).toEqual({ last_lat: 12.97 });
  });

  test('unapproved driver cannot go online', async () => {
    const t = await setup();
    const d = await loginAs(t.app, 'driver');
    expect((await t.app.inject({ method: 'POST', url: '/driver/online', headers: d.h, payload: {} })).statusCode).toBe(403);
  });

  test('approved driver goes online with a location and offline again', async () => {
    const t = await setup();
    const a = await assignedBooking(t.app, t.db, t.clock.now());
    t.db.prepare('UPDATE driver_profiles SET online=0 WHERE user_id=?').run(a.d.user.id);
    const on = await t.app.inject({ method: 'POST', url: '/driver/online', headers: a.d.h, payload: { lat: 12.98, lng: 77.6 } });
    expect(on.statusCode).toBe(200);
    expect(t.db.prepare('SELECT online, last_lat FROM driver_profiles WHERE user_id=?').get(a.d.user.id)).toEqual({ online: 1, last_lat: 12.98 });
    await t.app.inject({ method: 'POST', url: '/driver/offline', headers: a.d.h });
    expect(t.db.prepare('SELECT online FROM driver_profiles WHERE user_id=?').get(a.d.user.id)).toEqual({ online: 0 });
  });
});
