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
