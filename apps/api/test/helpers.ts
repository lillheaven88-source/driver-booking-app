import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp, type Deps } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { openDb } from '../src/db/index.ts';
import { FakeClock } from '../src/lib/clock.ts';
import { FakeGoogleVerifier, FakeSms } from './fakes.ts';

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
  const deps: Deps = { config, db, clock, googleVerifier: new FakeGoogleVerifier(), sms: new FakeSms(), ...opts.deps } as Deps;
  const app = await buildApp(deps);
  return { app, deps, clock, db, config };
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
