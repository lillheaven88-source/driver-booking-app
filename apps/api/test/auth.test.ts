import { describe, expect, test } from 'vitest';
import { makeTestApp } from './helpers.ts';

const login = (app: any, idToken: string, role = 'customer') =>
  app.inject({ method: 'POST', url: '/auth/google', payload: { idToken, role } });

describe('auth', () => {
  test('new customer login returns a token usable on /me', async () => {
    const { app } = await makeTestApp();
    const res = await login(app, 'tok:sub1:a@x.com');
    expect(res.statusCode).toBe(200);
    const { token, user } = res.json();
    expect(user.role).toBe('customer');
    const me = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.json().user.email).toBe('a@x.com');
  });

  test('login sets a session cookie that authenticates', async () => {
    const { app } = await makeTestApp();
    const res = await login(app, 'tok:sub1:a@x.com');
    const cookie = res.cookies.find((c: any) => c.name === 'sid');
    expect(cookie?.httpOnly).toBe(true);
    const me = await app.inject({ method: 'GET', url: '/me', cookies: { sid: cookie!.value } });
    expect(me.statusCode).toBe(200);
  });

  test('same account asking for another role gets 409', async () => {
    const { app } = await makeTestApp();
    await login(app, 'tok:sub1:a@x.com', 'customer');
    const res = await login(app, 'tok:sub1:a@x.com', 'driver');
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe('role_mismatch');
  });

  test('new driver gets a driver profile', async () => {
    const { app, db } = await makeTestApp();
    const { user } = (await login(app, 'tok:d1:d@x.com', 'driver')).json();
    expect(db.prepare('SELECT approval_status FROM driver_profiles WHERE user_id=?').get(user.id)).toEqual({
      approval_status: 'incomplete',
    });
  });

  test('allowlisted email becomes admin', async () => {
    const { app } = await makeTestApp();
    const res = await login(app, 'tok:adm:OPS@dilber.test', 'customer');
    expect(res.json().user.role).toBe('admin');
  });

  test('invalid google token is 401', async () => {
    const { app } = await makeTestApp();
    expect((await login(app, 'garbage')).statusCode).toBe(401);
  });

  test('no token on /me is 401', async () => {
    const { app } = await makeTestApp();
    expect((await app.inject({ method: 'GET', url: '/me' })).statusCode).toBe(401);
  });

  test('dev-login works in test and is 404 in production', async () => {
    const dev = await makeTestApp();
    const ok = await dev.app.inject({ method: 'POST', url: '/auth/dev-login', payload: { email: 'c@x.com', role: 'customer' } });
    expect(ok.statusCode).toBe(200);
    const prod = await makeTestApp({ config: { nodeEnv: 'production' } });
    const res = await prod.app.inject({ method: 'POST', url: '/auth/dev-login', payload: { email: 'c@x.com', role: 'customer' } });
    expect(res.statusCode).toBe(404);
  });

  test('logout invalidates the token', async () => {
    const { app } = await makeTestApp();
    const { token } = (await login(app, 'tok:sub1:a@x.com')).json();
    const h = { authorization: `Bearer ${token}` };
    await app.inject({ method: 'POST', url: '/auth/logout', headers: h });
    expect((await app.inject({ method: 'GET', url: '/me', headers: h })).statusCode).toBe(401);
  });

  test('session expires after 30 days', async () => {
    const { app, clock } = await makeTestApp();
    const { token } = (await login(app, 'tok:sub1:a@x.com')).json();
    clock.advance(31 * 24 * 3600_000);
    const me = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.statusCode).toBe(401);
  });

  test('suspended user is rejected by role-protected routes', async () => {
    const { app, db } = await makeTestApp();
    const { token, user } = (await login(app, 'tok:sub1:a@x.com')).json();
    db.prepare("UPDATE users SET status='suspended' WHERE id=?").run(user.id);
    const me = await app.inject({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.statusCode).toBe(403);
  });
});
