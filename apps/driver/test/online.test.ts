import { describe, expect, test, vi } from 'vitest';
import { createOnlineController } from '../src/online.ts';

function setup(opts: { deny?: boolean } = {}) {
  let t = 1_000_000;
  let watcher: ((p: any) => void) | null = null;
  const pos = (lat: number, lng: number) => ({ coords: { latitude: lat, longitude: lng, accuracy: 10 } });
  const geolocation = {
    getCurrentPosition: (ok: any, err: any) => (opts.deny ? err({ code: 1 }) : ok(pos(12.97, 77.6))),
    watchPosition: (ok: any) => {
      watcher = ok;
      return 7;
    },
    clearWatch: vi.fn(),
  };
  const release = vi.fn().mockResolvedValue(undefined);
  const wakeLock = vi.fn().mockResolvedValue({ release });
  const emit = vi.fn();
  const post = vi.fn().mockResolvedValue({});
  const doc = new EventTarget() as EventTarget & { visibilityState: string };
  doc.visibilityState = 'visible';
  const c = createOnlineController({ geolocation: geolocation as any, wakeLock, emit, post, now: () => t, doc: doc as any });
  return {
    c, emit, post, wakeLock, release, geolocation,
    advance: (ms: number) => (t += ms),
    ping: (lat: number, lng: number) => watcher!(pos(lat, lng)),
    setVisibility: (v: string) => {
      doc.visibilityState = v;
      doc.dispatchEvent(new Event('visibilitychange'));
    },
  };
}

const NORTH_10M = 12.97 + 10 / 111_200;
const NORTH_60M = 12.97 + 60 / 111_200;

describe('online controller', () => {
  test('going online posts location, emits and keeps the screen awake', async () => {
    const s = setup();
    await s.c.goOnline();
    expect(s.post).toHaveBeenCalledWith('/driver/online', { lat: 12.97, lng: 77.6 });
    expect(s.emit).toHaveBeenCalledWith(12.97, 77.6);
    expect(s.wakeLock).toHaveBeenCalledTimes(1);
    expect(s.c.state.online).toBe(true);
  });

  test('location pings are throttled to 10 s unless the driver moved 50 m', async () => {
    const s = setup();
    await s.c.goOnline();
    s.advance(3000);
    s.ping(NORTH_10M, 77.6);
    expect(s.emit).toHaveBeenCalledTimes(1);
    s.advance(8000);
    s.ping(NORTH_10M, 77.6);
    expect(s.emit).toHaveBeenCalledTimes(2);
    s.advance(1000);
    s.ping(NORTH_10M + 60 / 111_200, 77.6);
    expect(s.emit).toHaveBeenCalledTimes(3);
    void NORTH_60M;
  });

  test('denied location rejects and never goes online', async () => {
    const s = setup({ deny: true });
    await expect(s.c.goOnline()).rejects.toMatchObject({ code: 'location_denied' });
    expect(s.post).not.toHaveBeenCalled();
    expect(s.c.state.online).toBe(false);
  });

  test('coming back from the background re-acquires the lock and flags missed jobs', async () => {
    const s = setup();
    await s.c.goOnline();
    s.setVisibility('hidden');
    s.advance(10_000);
    s.setVisibility('visible');
    await Promise.resolve();
    expect(s.wakeLock).toHaveBeenCalledTimes(2);
    expect(s.c.state.missedWhileHidden).toBe(true);
    s.c.dismissMissed();
    expect(s.c.state.missedWhileHidden).toBe(false);
  });

  test('going offline stops watching, releases the lock and tells the server', async () => {
    const s = setup();
    await s.c.goOnline();
    await s.c.goOffline();
    expect(s.geolocation.clearWatch).toHaveBeenCalledWith(7);
    expect(s.release).toHaveBeenCalled();
    expect(s.post).toHaveBeenLastCalledWith('/driver/offline', {});
    expect(s.c.state.online).toBe(false);
  });
});

describe('review fixes', () => {
  test('returning from the background re-registers online with the server', async () => {
    const s = setup();
    await s.c.goOnline();
    s.post.mockClear();
    s.setVisibility('hidden');
    s.advance(10_000);
    s.setVisibility('visible');
    await Promise.resolve();
    expect(s.post).toHaveBeenCalledWith('/driver/online', expect.objectContaining({ lat: expect.any(Number), lng: expect.any(Number) }));
  });

  test('ensureTracking goes online only when not already online', async () => {
    const s = setup();
    await s.c.ensureTracking();
    expect(s.post).toHaveBeenCalledTimes(1);
    await s.c.ensureTracking();
    expect(s.post).toHaveBeenCalledTimes(1);
  });
});

test('stopOnline goes offline and drops the page controller (logout)', async () => {
  vi.resetModules();
  const post = vi.fn().mockResolvedValue({});
  vi.doMock('@dilber/web-kit', () => ({ api: (p: string, o: any) => post(p, o?.body), useSocket: () => ({ socket: null }) }));
  const mod = await import('../src/useOnline.ts');
  await mod.stopOnline();
  expect(post).toHaveBeenCalledWith('/driver/offline', {});
  vi.doUnmock('@dilber/web-kit');
});
