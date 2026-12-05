import { expect, test } from 'vitest';
import { loadConfig } from '../src/config.ts';
import { openDb } from '../src/db/index.ts';
import { makeTestApp } from './helpers.ts';

test('GET /health', async () => {
  const { app } = await makeTestApp();
  const res = await app.inject({ method: 'GET', url: '/health' });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ ok: true });
});

test('migrations apply once', () => {
  const db = openDb(':memory:');
  expect(db.prepare('SELECT count(*) AS n FROM schema_migrations').get()).toEqual({ n: 2 });
  expect(db.prepare("SELECT name FROM sqlite_master WHERE name='bookings'").get()).toBeTruthy();
});

test('production config requires an encryption key', () => {
  expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow(/DOCS_ENC_KEY/);
});

test('unknown route returns 404 json', async () => {
  const { app } = await makeTestApp();
  const res = await app.inject({ method: 'GET', url: '/nope' });
  expect(res.statusCode).toBe(404);
});

test('empty DOCS_ENC_KEY in development falls back to the dev key', () => {
  expect(loadConfig({ NODE_ENV: 'development', DOCS_ENC_KEY: '' }).docsEncKeyHex).toHaveLength(64);
});
