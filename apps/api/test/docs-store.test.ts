import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { decryptBuffer, encryptBuffer } from '../src/drivers/docs-store.ts';
import { JPEG, loginAs, makeTestApp, multipartFile, verifyPhone } from './helpers.ts';

const KEY = 'b'.repeat(64);

test('encrypt/decrypt round-trip', () => {
  const e = encryptBuffer(Buffer.from('hello'), KEY);
  expect(decryptBuffer(e.data, e.iv, e.authTag, KEY).toString()).toBe('hello');
});

test('tampered ciphertext throws', () => {
  const e = encryptBuffer(Buffer.from('hello'), KEY);
  e.data[0] = e.data[0]! ^ 1;
  expect(() => decryptBuffer(e.data, e.iv, e.authTag, KEY)).toThrow();
});

test('file on disk is not plaintext', async () => {
  const { app, db, config } = await makeTestApp();
  const d = await loginAs(app, 'driver');
  verifyPhone(db, d.user.id);
  const mp = multipartFile(JPEG, 'a.jpg', 'image/jpeg');
  await app.inject({ method: 'POST', url: '/driver/documents/aadhaar', headers: { ...d.h, ...mp.headers }, payload: mp.payload });
  const files = readdirSync(config.docsDir);
  expect(files).toHaveLength(1);
  expect(readFileSync(join(config.docsDir, files[0]!)).equals(JPEG)).toBe(false);
});
