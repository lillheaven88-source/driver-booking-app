import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { purgeRejectedDocuments } from '../src/drivers/docs-store.ts';
import { JPEG, loginAs, makeTestApp, multipartFile, verifyPhone } from './helpers.ts';

async function driverWithDocs(app: any, db: any, kinds = ['photo', 'licence', 'aadhaar']) {
  const d = await loginAs(app, 'driver');
  verifyPhone(db, d.user.id);
  await app.inject({ method: 'PUT', url: '/driver/profile', headers: d.h, payload: { licenceNo: 'KA01X', transmissions: ['manual'] } });
  for (const kind of kinds) {
    const mp = multipartFile(JPEG, `${kind}.jpg`, 'image/jpeg');
    await app.inject({ method: 'POST', url: `/driver/documents/${kind}`, headers: { ...d.h, ...mp.headers }, payload: mp.payload });
  }
  return d;
}
const status = async (app: any, h: any) => (await app.inject({ method: 'GET', url: '/driver/profile', headers: h })).json().approvalStatus;

describe('driver onboarding', () => {
  test('stays incomplete until all documents are uploaded', async () => {
    const { app, db } = await makeTestApp();
    const d = await driverWithDocs(app, db, ['photo', 'licence']);
    expect(await status(app, d.h)).toBe('incomplete');
    const mp = multipartFile(JPEG, 'a.jpg', 'image/jpeg');
    await app.inject({ method: 'POST', url: '/driver/documents/aadhaar', headers: { ...d.h, ...mp.headers }, payload: mp.payload });
    expect(await status(app, d.h)).toBe('pending_approval');
  });

  test('upload over 5 MB is 400', async () => {
    const { app, db } = await makeTestApp();
    const d = await loginAs(app, 'driver');
    verifyPhone(db, d.user.id);
    const mp = multipartFile(Buffer.alloc(6 * 1024 * 1024), 'big.jpg', 'image/jpeg');
    const res = await app.inject({ method: 'POST', url: '/driver/documents/photo', headers: { ...d.h, ...mp.headers }, payload: mp.payload });
    expect(res.statusCode).toBe(400);
  });

  test('pdf upload is 400', async () => {
    const { app, db } = await makeTestApp();
    const d = await loginAs(app, 'driver');
    verifyPhone(db, d.user.id);
    const mp = multipartFile(Buffer.from('%PDF-1.4'), 'a.pdf', 'application/pdf');
    const res = await app.inject({ method: 'POST', url: '/driver/documents/photo', headers: { ...d.h, ...mp.headers }, payload: mp.payload });
    expect(res.statusCode).toBe(400);
  });

  test('admin approves', async () => {
    const { app, db } = await makeTestApp();
    const d = await driverWithDocs(app, db);
    const a = await loginAs(app, 'admin');
    expect((await app.inject({ method: 'POST', url: `/admin/drivers/${d.user.id}/approve`, headers: a.h })).statusCode).toBe(200);
    expect(await status(app, d.h)).toBe('approved');
  });

  test('cannot approve an incomplete profile', async () => {
    const { app, db } = await makeTestApp();
    const d = await driverWithDocs(app, db, ['photo']);
    const a = await loginAs(app, 'admin');
    expect((await app.inject({ method: 'POST', url: `/admin/drivers/${d.user.id}/approve`, headers: a.h })).statusCode).toBe(409);
  });

  test('reject stores reason and time', async () => {
    const { app, db, clock } = await makeTestApp();
    const d = await driverWithDocs(app, db);
    const a = await loginAs(app, 'admin');
    await app.inject({ method: 'POST', url: `/admin/drivers/${d.user.id}/reject`, headers: a.h, payload: { reason: 'blurry licence' } });
    const p = (await app.inject({ method: 'GET', url: '/driver/profile', headers: d.h })).json();
    expect(p).toMatchObject({ approvalStatus: 'rejected', rejectReason: 'blurry licence' });
    expect(db.prepare('SELECT rejected_at FROM driver_profiles WHERE user_id=?').get(d.user.id)).toEqual({ rejected_at: clock.now() });
  });

  test('admin document view is logged and returns the original image', async () => {
    const { app, db } = await makeTestApp();
    const d = await driverWithDocs(app, db);
    const a = await loginAs(app, 'admin');
    const detail = (await app.inject({ method: 'GET', url: `/admin/drivers/${d.user.id}`, headers: a.h })).json();
    const doc = detail.documents.find((x: any) => x.kind === 'aadhaar');
    const res = await app.inject({ method: 'GET', url: `/admin/documents/${doc.id}`, headers: a.h });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/jpeg');
    expect(res.rawPayload.equals(JPEG)).toBe(true);
    expect(db.prepare('SELECT count(*) n FROM doc_access_log WHERE document_id=?').get(doc.id)).toEqual({ n: 1 });
  });

  test('driver cannot read admin documents', async () => {
    const { app, db } = await makeTestApp();
    const d = await driverWithDocs(app, db);
    expect((await app.inject({ method: 'GET', url: '/admin/documents/x', headers: d.h })).statusCode).toBe(403);
  });

  test('re-upload replaces the previous document of that kind', async () => {
    const { app, db, config } = await makeTestApp();
    const d = await driverWithDocs(app, db);
    const mp = multipartFile(JPEG, 'b.jpg', 'image/jpeg');
    await app.inject({ method: 'POST', url: '/driver/documents/photo', headers: { ...d.h, ...mp.headers }, payload: mp.payload });
    expect(readdirSync(config.docsDir)).toHaveLength(3);
  });

  test('rejected documents are purged after 30 days, not before', async () => {
    const { app, db, clock, config, deps } = await makeTestApp();
    const d = await driverWithDocs(app, db);
    const a = await loginAs(app, 'admin');
    await app.inject({ method: 'POST', url: `/admin/drivers/${d.user.id}/reject`, headers: a.h, payload: { reason: 'x' } });
    clock.advance(29 * 24 * 3600_000);
    purgeRejectedDocuments(deps);
    expect(readdirSync(config.docsDir)).toHaveLength(3);
    clock.advance(2 * 24 * 3600_000);
    purgeRejectedDocuments(deps);
    expect(readdirSync(config.docsDir)).toHaveLength(0);
    expect(db.prepare('SELECT count(*) n FROM driver_documents').get()).toEqual({ n: 0 });
    expect(existsSync(config.docsDir)).toBe(true);
  });

  test('suspended driver is rejected', async () => {
    const { app, db } = await makeTestApp();
    const d = await driverWithDocs(app, db);
    const a = await loginAs(app, 'admin');
    await app.inject({ method: 'POST', url: `/admin/drivers/${d.user.id}/suspend`, headers: a.h });
    expect((await app.inject({ method: 'GET', url: '/driver/profile', headers: d.h })).statusCode).toBe(403);
    await app.inject({ method: 'POST', url: `/admin/drivers/${d.user.id}/unsuspend`, headers: a.h });
    expect((await app.inject({ method: 'GET', url: '/driver/profile', headers: d.h })).statusCode).toBe(200);
  });
});
