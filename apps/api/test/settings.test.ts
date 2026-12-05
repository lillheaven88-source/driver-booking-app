import { describe, expect, test } from 'vitest';
import { DEFAULT_SETTINGS, getSettings } from '../src/settings/store.ts';
import { loginAs, makeTestApp } from './helpers.ts';

describe('settings', () => {
  test('defaults match the spec', async () => {
    const { db } = await makeTestApp();
    expect(getSettings(db)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS).toMatchObject({
      hourlyRatePaise: 20000, nightSurchargePerHourPaise: 5000, nightStartHour: 22, nightEndHour: 6,
      minHours: 2, commissionPct: 20, matchRadiiKm: [3, 5, 8], matchBatchSize: 5, offerWindowSec: 30,
      matchTimeoutSec: 120, locationStaleSec: 120, dropoutStaleSec: 300, autoEndExtraHours: 4, upfrontStartOffsetMin: 30,
    });
  });

  test('admin patch persists', async () => {
    const { app, db } = await makeTestApp();
    const { h } = await loginAs(app, 'admin');
    const res = await app.inject({ method: 'PATCH', url: '/admin/settings', headers: h, payload: { hourlyRatePaise: 25000 } });
    expect(res.statusCode).toBe(200);
    expect(getSettings(db).hourlyRatePaise).toBe(25000);
    expect(getSettings(db).minHours).toBe(2);
  });

  test('commission over 100 is rejected', async () => {
    const { app } = await makeTestApp();
    const { h } = await loginAs(app, 'admin');
    const res = await app.inject({ method: 'PATCH', url: '/admin/settings', headers: h, payload: { commissionPct: 150 } });
    expect(res.statusCode).toBe(400);
  });

  test('radii must ascend', async () => {
    const { app } = await makeTestApp();
    const { h } = await loginAs(app, 'admin');
    const res = await app.inject({ method: 'PATCH', url: '/admin/settings', headers: h, payload: { matchRadiiKm: [5, 3] } });
    expect(res.statusCode).toBe(400);
  });

  test('non-admin cannot patch', async () => {
    const { app } = await makeTestApp();
    const { h } = await loginAs(app, 'customer');
    expect((await app.inject({ method: 'PATCH', url: '/admin/settings', headers: h, payload: {} })).statusCode).toBe(403);
  });

  test('public settings expose pricing only', async () => {
    const { app } = await makeTestApp();
    const body = (await app.inject({ method: 'GET', url: '/settings/public' })).json();
    expect(body).toEqual({ hourlyRatePaise: 20000, nightSurchargePerHourPaise: 5000, nightStartHour: 22, nightEndHour: 6, minHours: 2 });
  });
});
