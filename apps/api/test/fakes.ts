import type { GoogleVerifier } from '../src/auth/google.ts';

/** Accepts tokens shaped "tok:<sub>:<email>". */
export class FakeGoogleVerifier implements GoogleVerifier {
  async verify(idToken: string) {
    const m = /^tok:([^:]+):(.+)$/.exec(idToken);
    if (!m) throw new Error('bad token');
    return { sub: m[1]!, email: m[2]!, name: m[2]!.split('@')[0]!, picture: null };
  }
}

export class FakeSms {
  sent: { phone: string; text: string }[] = [];
  async send(phone: string, text: string) {
    this.sent.push({ phone, text });
  }
}

export class FakeMatcher {
  starts: { bookingId: string; exclude: string[] }[] = [];
  stops: string[] = [];
  start(bookingId: string, exclude: string[] = []) {
    this.starts.push({ bookingId, exclude });
  }
  stop(bookingId: string) {
    this.stops.push(bookingId);
  }
}

export class FakeNotifier {
  calls: { fn: string; args: any[] }[] = [];
  of(fn: string) {
    return this.calls.filter((c) => c.fn === fn).map((c) => c.args);
  }
  bookingUpdated(...args: any[]) { this.calls.push({ fn: 'bookingUpdated', args }); }
  offerNew(...args: any[]) { this.calls.push({ fn: 'offerNew', args }); }
  offerWithdrawn(...args: any[]) { this.calls.push({ fn: 'offerWithdrawn', args }); }
  driverLocation(...args: any[]) { this.calls.push({ fn: 'driverLocation', args }); }
  adminAlert(...args: any[]) { this.calls.push({ fn: 'adminAlert', args }); }
  driverPresence(...args: any[]) { this.calls.push({ fn: 'driverPresence', args }); }
}

/** Manual timers driven by a FakeClock: tick(ms) advances the clock and fires due callbacks in order. */
export class FakeTimers {
  private q: { id: number; at: number; fn: () => void }[] = [];
  private seq = 0;
  private clock: { now(): number; advance(ms: number): void };
  constructor(clock: { now(): number; advance(ms: number): void }) {
    this.clock = clock;
  }
  setTimeout(fn: () => void, ms: number) {
    const id = ++this.seq;
    this.q.push({ id, at: this.clock.now() + ms, fn });
    return id;
  }
  clearTimeout(h: unknown) {
    this.q = this.q.filter((t) => t.id !== h);
  }
  async tick(ms: number) {
    const end = this.clock.now() + ms;
    for (;;) {
      this.q.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.q[0];
      if (!next || next.at > end) break;
      this.q.shift();
      this.clock.advance(next.at - this.clock.now());
      next.fn();
      await new Promise((r) => setImmediate(r));
    }
    this.clock.advance(end - this.clock.now());
    await new Promise((r) => setImmediate(r));
  }
}
