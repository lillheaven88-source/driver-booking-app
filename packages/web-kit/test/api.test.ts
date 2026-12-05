import { afterEach, expect, test, vi } from 'vitest';
import { api, ApiError, errorMessage } from '../src/api.ts';
import { i18n } from '../src/i18n.ts';

const reply = (status: number, body?: unknown) =>
  vi.fn().mockResolvedValue(new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));

afterEach(() => vi.unstubAllGlobals());

test('prefixes /api, sends credentials and JSON', async () => {
  const f = reply(200, { ok: true });
  vi.stubGlobal('fetch', f);
  expect(await api('/x', { method: 'POST', body: { a: 1 } })).toEqual({ ok: true });
  const [url, init] = f.mock.calls[0]!;
  expect(url).toBe('/api/x');
  expect(init.credentials).toBe('include');
  expect(init.body).toBe('{"a":1}');
  expect(init.headers['content-type']).toBe('application/json');
});

test('error body becomes ApiError with extra fields', async () => {
  vi.stubGlobal('fetch', reply(400, { code: 'wrong_otp', message: 'Wrong code', triesLeft: 3 }));
  const e = (await api('/x').catch((x) => x)) as ApiError;
  expect(e).toBeInstanceOf(ApiError);
  expect(e.status).toBe(400);
  expect(e.code).toBe('wrong_otp');
  expect(e.extra.triesLeft).toBe(3);
});

test('network failure is code network', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
  const e = (await api('/x').catch((x) => x)) as ApiError;
  expect(e.code).toBe('network');
  expect(e.status).toBe(0);
});

test('204 resolves to null', async () => {
  vi.stubGlobal('fetch', reply(204));
  expect(await api('/x')).toBeNull();
});

test('form data is sent without a JSON content type', async () => {
  const f = reply(200, {});
  vi.stubGlobal('fetch', f);
  const fd = new FormData();
  await api('/up', { method: 'POST', form: fd });
  expect(f.mock.calls[0]![1].body).toBe(fd);
  expect(f.mock.calls[0]![1].headers['content-type']).toBeUndefined();
});

test('errorMessage maps known codes and falls back', () => {
  const t = i18n.t.bind(i18n);
  expect(errorMessage(new ApiError(409, 'car_in_use', ''), t)).toMatch(/booking/i);
  expect(errorMessage(new ApiError(500, 'weird', ''), t)).toBe('Something went wrong. Try again.');
  expect(errorMessage(new Error('x'), t)).toBe('Something went wrong. Try again.');
});
