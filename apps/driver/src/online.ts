const EMIT_EVERY_MS = 10_000;
const EMIT_ON_MOVE_M = 50;
const HIDDEN_WARN_MS = 5_000;

type GeoLike = Pick<Geolocation, 'getCurrentPosition' | 'watchPosition' | 'clearWatch'>;
type LockLike = { release(): Promise<void> };
export type OnlineState = { online: boolean; missedWhileHidden: boolean };

export class LocationDeniedError extends Error {
  code = 'location_denied';
}

function metres(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/**
 * Online mode for the driver PWA: location to the server, screen kept awake, and a warning when the
 * page spent time in the background (a web app can't ring or track reliably there).
 */
export function createOnlineController(deps: {
  geolocation: GeoLike;
  wakeLock: () => Promise<LockLike | null>;
  emit: (lat: number, lng: number) => void;
  post: (path: string, body: unknown) => Promise<unknown>;
  now: () => number;
  doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'>;
}) {
  let state: OnlineState = { online: false, missedWhileHidden: false };
  const subs = new Set<(s: OnlineState) => void>();
  let watchId: number | null = null;
  let lock: LockLike | null = null;
  let last: { lat: number; lng: number; t: number } | null = null;
  let hiddenAt: number | null = null;

  const set = (patch: Partial<OnlineState>) => {
    state = { ...state, ...patch };
    subs.forEach((f) => f(state));
  };

  const acquireLock = async () => {
    try {
      lock = await deps.wakeLock();
    } catch {
      lock = null;
    }
  };

  const onPosition = (p: GeolocationPosition) => {
    const cur = { lat: p.coords.latitude, lng: p.coords.longitude };
    const now = deps.now();
    if (!last || now - last.t >= EMIT_EVERY_MS || metres(last, cur) >= EMIT_ON_MOVE_M) {
      last = { ...cur, t: now };
      deps.emit(cur.lat, cur.lng);
    }
  };

  const onVisibility = () => {
    if (!state.online) return;
    if (deps.doc.visibilityState === 'hidden') {
      hiddenAt = deps.now();
      return;
    }
    if (hiddenAt != null && deps.now() - hiddenAt > HIDDEN_WARN_MS) {
      set({ missedWhileHidden: true });
      // The server marks silent drivers offline after a couple of minutes: register again.
      if (last) void deps.post('/driver/online', { lat: last.lat, lng: last.lng }).catch(() => undefined);
    }
    hiddenAt = null;
    void acquireLock();
  };

  const currentPosition = () =>
    new Promise<GeolocationPosition>((resolve, reject) =>
      deps.geolocation.getCurrentPosition(resolve, (e) => reject(e?.code === 1 ? new LocationDeniedError() : e), {
        enableHighAccuracy: true,
        timeout: 15_000,
      }),
    );

  return {
    get state() {
      return state;
    },
    subscribe(f: (s: OnlineState) => void) {
      subs.add(f);
      return () => subs.delete(f);
    },
    async goOnline() {
      const p = await currentPosition();
      const lat = p.coords.latitude;
      const lng = p.coords.longitude;
      await deps.post('/driver/online', { lat, lng });
      last = { lat, lng, t: deps.now() };
      deps.emit(lat, lng);
      watchId = deps.geolocation.watchPosition(onPosition, () => undefined, { enableHighAccuracy: true, maximumAge: 5_000 });
      await acquireLock();
      deps.doc.addEventListener('visibilitychange', onVisibility);
      set({ online: true, missedWhileHidden: false });
    },
    async goOffline() {
      if (watchId != null) deps.geolocation.clearWatch(watchId);
      watchId = null;
      deps.doc.removeEventListener('visibilitychange', onVisibility);
      await lock?.release().catch(() => undefined);
      lock = null;
      set({ online: false, missedWhileHidden: false });
      await deps.post('/driver/offline', {});
    },
    /** Keep location flowing during an active job (e.g. after a reload), without the online button. */
    async ensureTracking() {
      if (!state.online) await this.goOnline();
    },
    dismissMissed() {
      set({ missedWhileHidden: false });
    },
  };
}

export type OnlineController = ReturnType<typeof createOnlineController>;

/** Fixed-position geolocation for local testing (dev only): re-reports the same point every 10 s. */
export function fixedGeolocation(lat: number, lng: number): GeoLike {
  const pos = { coords: { latitude: lat, longitude: lng, accuracy: 5 }, timestamp: Date.now() } as unknown as GeolocationPosition;
  const timers = new Map<number, ReturnType<typeof setInterval>>();
  let seq = 0;
  return {
    getCurrentPosition: (ok) => setTimeout(() => ok(pos), 0),
    watchPosition: (ok) => {
      const id = ++seq;
      timers.set(id, setInterval(() => ok(pos), EMIT_EVERY_MS));
      return id;
    },
    clearWatch: (id) => {
      clearInterval(timers.get(id));
      timers.delete(id);
    },
  };
}
