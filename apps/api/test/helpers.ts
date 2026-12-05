import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp, type Deps } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { openDb } from '../src/db/index.ts';
import { FakeClock } from '../src/lib/clock.ts';
import { FakeGoogleVerifier, FakeMatcher, FakeNotifier, FakeSms, FakeTimers } from './fakes.ts';
import { MockGateway } from '../src/payments/mock.ts';

/** 2026-12-05 12:00 IST */
export const NOON_IST = Date.UTC(2026, 11, 5, 12, 0) - 330 * 60_000;

export function testConfig(overrides: Partial<Config> = {}): Config {
  return {
    ...loadConfig({ NODE_ENV: 'test' }),
    docsDir: mkdtempSync(join(tmpdir(), 'dilber-docs-')),
    docsEncKeyHex: 'a'.repeat(64),
    adminEmails: ['ops@dilber.test'],
    ...overrides,
  };
}

export async function makeTestApp(opts: { config?: Partial<Config>; deps?: Partial<Deps> } = {}) {
  const clock = new FakeClock(NOON_IST);
  const config = testConfig(opts.config);
  const db = openDb(':memory:');
  const deps: Deps = { config, db, clock, googleVerifier: new FakeGoogleVerifier(), sms: new FakeSms(), payments: new MockGateway(), notifier: new FakeNotifier(), matcher: new FakeMatcher(), timers: new FakeTimers(clock), ...opts.deps } as Deps;
  const app = await buildApp(deps);
  return { app, deps, clock, db, config, services: app.services, payments: deps.payments as MockGateway, notifier: deps.notifier as unknown as FakeNotifier, matcher: deps.matcher as unknown as FakeMatcher, timers: deps.timers as unknown as FakeTimers };
}

let emailSeq = 0;
/** Logs in via dev-login; returns token, user and an auth header object. */
export async function loginAs(app: any, role: 'customer' | 'driver' | 'admin', email?: string) {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/dev-login',
    payload: { email: email ?? `${role}${++emailSeq}@x.com`, role },
  });
  if (res.statusCode !== 200) throw new Error(`login failed: ${res.body}`);
  const { token, user } = res.json();
  return { token, user, h: { authorization: `Bearer ${token}` } };
}

/** Marks the user's phone verified directly in the DB. */
export function verifyPhone(db: any, userId: string, phone = '+919876543210') {
  db.prepare('UPDATE users SET phone = ?, phone_verified = 1 WHERE id = ?').run(phone, userId);
}

export async function verifiedCustomer(app: any, db: any, email?: string) {
  const c = await loginAs(app, 'customer', email);
  verifyPhone(db, c.user.id);
  return c;
}

export function multipartFile(buf: Buffer, filename: string, mime: string) {
  const boundary = '----dilbertest' + Math.random().toString(16).slice(2);
  const head = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: ${mime}\r\n\r\n`,
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
  return { payload: Buffer.concat([head, buf, tail]), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}

export const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);

/** Creates a driver with complete profile + docs, approved by an admin. */
export async function approvedDriver(app: any, db: any, opts: { email?: string; transmissions?: string[] } = {}) {
  const d = await loginAs(app, 'driver', opts.email);
  verifyPhone(db, d.user.id, '+919800000' + String(Math.floor(Math.random() * 900) + 100));
  await app.inject({ method: 'PUT', url: '/driver/profile', headers: d.h, payload: { licenceNo: 'KA0120200001234', transmissions: opts.transmissions ?? ['manual', 'automatic'] } });
  for (const kind of ['photo', 'licence', 'aadhaar']) {
    const mp = multipartFile(JPEG, `${kind}.jpg`, 'image/jpeg');
    const r = await app.inject({ method: 'POST', url: `/driver/documents/${kind}`, headers: { ...d.h, ...mp.headers }, payload: mp.payload });
    if (r.statusCode !== 200) throw new Error(`upload failed ${r.body}`);
  }
  db.prepare("UPDATE driver_profiles SET approval_status='approved' WHERE user_id=?").run(d.user.id);
  return d;
}

export const MG_ROAD = { lat: 12.9756, lng: 77.6066 };

export async function customerWithCar(app: any, db: any, transmission = 'manual') {
  const c = await verifiedCustomer(app, db);
  const car = (await app.inject({ method: 'POST', url: '/cars', headers: c.h, payload: { make: 'Maruti', model: 'Swift', regNo: 'KA01AB1234', transmission } })).json();
  return { ...c, car };
}

export async function createBooking(app: any, c: { h: any; car: any }, extra: Record<string, unknown> = {}) {
  return app.inject({
    method: 'POST',
    url: '/bookings',
    headers: c.h,
    payload: { carId: c.car.id, ...MG_ROAD, address: 'MG Road, Bengaluru', hours: 2, ...extra },
  });
}

export async function mockPay(app: any, h: any, orderId: string) {
  return app.inject({ method: 'POST', url: '/payments/mock-pay', headers: h, payload: { orderId } });
}

/** Customer with car + a paid (requested) booking. */
export async function requestedBooking(app: any, db: any, transmission = 'manual') {
  const c = await customerWithCar(app, db, transmission);
  const { booking, order } = (await createBooking(app, c)).json();
  await mockPay(app, c.h, order.orderId);
  return { c, booking, order };
}

/** Approved driver, online at the given point with a fresh location. */
export async function onlineDriver(app: any, db: any, at: { lat: number; lng: number }, now: number, transmissions?: string[]) {
  const d = await approvedDriver(app, db, { transmissions });
  db.prepare('UPDATE driver_profiles SET online=1, last_lat=?, last_lng=?, last_seen_at=? WHERE user_id=?').run(at.lat, at.lng, now, d.user.id);
  return d;
}

/** Point `km` kilometres north of p. */
export const north = (p: { lat: number; lng: number }, km: number) => ({ lat: p.lat + km / 111.2, lng: p.lng });

/** A requested booking assigned to a fresh approved, online driver (bypasses matching). */
export async function assignedBooking(app: any, db: any, now: number) {
  const r = await requestedBooking(app, db);
  const d = await onlineDriver(app, db, MG_ROAD, now);
  db.prepare("UPDATE bookings SET state='assigned', driver_id=?, assigned_at=? WHERE id=?").run(d.user.id, now, r.booking.id);
  const otp = (db.prepare('SELECT otp FROM bookings WHERE id=?').get(r.booking.id) as { otp: string }).otp;
  return { ...r, d, otp };
}
