import { describe, expect, test } from 'vitest';
import { loginAs, makeTestApp, verifiedCustomer } from './helpers.ts';

const car = { make: 'Maruti', model: 'Swift', regNo: 'ka 01 ab 1234', transmission: 'manual' };

describe('cars', () => {
  test('add, list and delete own car', async () => {
    const { app, db } = await makeTestApp();
    const { h } = await verifiedCustomer(app, db);
    const add = await app.inject({ method: 'POST', url: '/cars', headers: h, payload: car });
    expect(add.statusCode).toBe(200);
    expect(add.json().regNo).toBe('KA01AB1234');
    const list = (await app.inject({ method: 'GET', url: '/cars', headers: h })).json();
    expect(list).toHaveLength(1);
    expect((await app.inject({ method: 'DELETE', url: `/cars/${list[0].id}`, headers: h })).statusCode).toBe(200);
    expect((await app.inject({ method: 'GET', url: '/cars', headers: h })).json()).toHaveLength(0);
  });

  test("another customer's car is 404", async () => {
    const { app, db } = await makeTestApp();
    const a = await verifiedCustomer(app, db);
    const b = await verifiedCustomer(app, db);
    const { id } = (await app.inject({ method: 'POST', url: '/cars', headers: a.h, payload: car })).json();
    expect((await app.inject({ method: 'DELETE', url: `/cars/${id}`, headers: b.h })).statusCode).toBe(404);
  });

  test('unverified phone is 403', async () => {
    const { app } = await makeTestApp();
    const { h } = await loginAs(app, 'customer');
    const res = await app.inject({ method: 'POST', url: '/cars', headers: h, payload: car });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe('phone_unverified');
  });

  test('bad transmission is 400', async () => {
    const { app, db } = await makeTestApp();
    const { h } = await verifiedCustomer(app, db);
    expect((await app.inject({ method: 'POST', url: '/cars', headers: h, payload: { ...car, transmission: 'cvt' } })).statusCode).toBe(400);
  });
});
