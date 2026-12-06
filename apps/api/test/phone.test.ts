import { describe, expect, test } from 'vitest';
import { loginAs, makeTestApp } from './helpers.ts';

const send = (app: any, h: any, phone: string) => app.inject({ method: 'POST', url: '/me/phone/send', headers: h, payload: { phone } });
const verify = (app: any, h: any, code: string) => app.inject({ method: 'POST', url: '/me/phone/verify', headers: h, payload: { code } });
const lastCode = (sms: any) => /(\d{6})/.exec(sms.sent.at(-1).text)![1]!;

describe('phone verification', () => {
  test('rejects a phone without +91 prefix', async () => {
    const { app } = await makeTestApp();
    const { h } = await loginAs(app, 'customer');
    expect((await send(app, h, '9876543210')).statusCode).toBe(400);
  });

  test('send then verify marks phone verified', async () => {
    const { app, deps } = await makeTestApp();
    const { h } = await loginAs(app, 'customer');
    expect((await send(app, h, '+919876543210')).statusCode).toBe(200);
    const sms = deps.sms as any;
    expect(sms.sent[0].phone).toBe('+919876543210');
    expect((await verify(app, h, lastCode(sms))).statusCode).toBe(200);
    const me = (await app.inject({ method: 'GET', url: '/me', headers: h })).json().user;
    expect(me).toMatchObject({ phone: '+919876543210', phoneVerified: true });
  });

  test('five wrong codes lock out even the right code', async () => {
    const { app, deps } = await makeTestApp();
    const { h } = await loginAs(app, 'customer');
    await send(app, h, '+919876543210');
    const code = lastCode(deps.sms);
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) expect((await verify(app, h, wrong)).statusCode).toBe(400);
    expect((await verify(app, h, code)).statusCode).toBe(429);
  });

  test('resend within 60s is 429', async () => {
    const { app, clock } = await makeTestApp();
    const { h } = await loginAs(app, 'customer');
    await send(app, h, '+919876543210');
    expect((await send(app, h, '+919876543210')).statusCode).toBe(429);
    clock.advance(61_000);
    expect((await send(app, h, '+919876543210')).statusCode).toBe(200);
  });

  test('code expires after 10 minutes', async () => {
    const { app, deps, clock } = await makeTestApp();
    const { h } = await loginAs(app, 'customer');
    await send(app, h, '+919876543210');
    clock.advance(11 * 60_000);
    const res = await verify(app, h, lastCode(deps.sms));
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe('otp_expired');
  });

  test('test mode returns the code so it can be shown on screen', async () => {
    const { app, deps } = await makeTestApp();
    const { h } = await loginAs(app, 'customer');
    const res = await send(app, h, '+919876543210');
    expect(res.json()).toEqual({ ok: true, testCode: lastCode(deps.sms) });
  });

  test('production never returns the code', async () => {
    const { app, config } = await makeTestApp();
    const { h } = await loginAs(app, 'customer'); // dev login only exists outside production
    config.nodeEnv = 'production';
    const res = await send(app, h, '+919876543210');
    expect(res.json()).toEqual({ ok: true });
  });

  test('admins cannot use phone verification', async () => {
    const { app } = await makeTestApp();
    const { h } = await loginAs(app, 'admin');
    expect((await send(app, h, '+919876543210')).statusCode).toBe(403);
  });
});
