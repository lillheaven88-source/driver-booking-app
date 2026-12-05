import { afterEach, expect, test, vi } from 'vitest';
import { geocode } from '../src/map/geocode.ts';

afterEach(() => vi.unstubAllGlobals());

test('short queries return nothing without a request', async () => {
  const f = vi.fn();
  vi.stubGlobal('fetch', f);
  expect(await geocode('ab')).toEqual([]);
  expect(f).not.toHaveBeenCalled();
});

test('searches inside Bengaluru and maps results', async () => {
  const f = vi.fn().mockResolvedValue(new Response(JSON.stringify([{ display_name: 'MG Road, Bengaluru', lat: '12.9756', lon: '77.6066' }])));
  vi.stubGlobal('fetch', f);
  expect(await geocode('mg road')).toEqual([{ label: 'MG Road, Bengaluru', lat: 12.9756, lng: 77.6066 }]);
  const url = new URL(f.mock.calls[0]![0]);
  expect(url.hostname).toBe('nominatim.openstreetmap.org');
  expect(url.searchParams.get('bounded')).toBe('1');
  expect(url.searchParams.get('countrycodes')).toBe('in');
  expect(url.searchParams.get('q')).toBe('mg road');
});
