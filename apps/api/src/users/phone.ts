import { createHash, randomInt, timingSafeEqual } from 'node:crypto';
import type { Deps } from '../app.ts';
import { badRequest, tooMany } from '../lib/errors.ts';

export const PHONE_RE = /^\+91[6-9]\d{9}$/;
const EXPIRY_MS = 10 * 60_000;
const RESEND_MS = 60_000;
const MAX_ATTEMPTS = 5;

const hash = (code: string) => createHash('sha256').update(code).digest('hex');

type OtpRow = { phone: string; code_hash: string; sent_at: number; expires_at: number; attempts: number };

/** Returns the code so test mode can show it on screen; callers must not expose it in production. */
export async function sendPhoneOtp(deps: Deps, userId: string, phone: string): Promise<string> {
  if (!PHONE_RE.test(phone)) throw badRequest('invalid_phone');
  const now = deps.clock.now();
  const prev = deps.db.prepare('SELECT * FROM phone_otps WHERE user_id = ?').get(userId) as OtpRow | undefined;
  if (prev && now - prev.sent_at < RESEND_MS) throw tooMany('otp_resend_too_soon');
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  deps.db
    .prepare(
      `INSERT INTO phone_otps (user_id, phone, code_hash, sent_at, expires_at, attempts) VALUES (?, ?, ?, ?, ?, 0)
       ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone, code_hash=excluded.code_hash,
         sent_at=excluded.sent_at, expires_at=excluded.expires_at, attempts=0`,
    )
    .run(userId, phone, hash(code), now, now + EXPIRY_MS);
  await deps.sms.send(phone, `Your Driven On Demand code is ${code}`);
  return code;
}

export function verifyPhoneOtp(deps: Deps, userId: string, code: string) {
  const row = deps.db.prepare('SELECT * FROM phone_otps WHERE user_id = ?').get(userId) as OtpRow | undefined;
  if (!row) throw badRequest('otp_not_sent');
  if (row.attempts >= MAX_ATTEMPTS) throw tooMany('otp_locked');
  if (deps.clock.now() > row.expires_at) throw badRequest('otp_expired');
  const ok = timingSafeEqual(Buffer.from(hash(code)), Buffer.from(row.code_hash));
  if (!ok) {
    deps.db.prepare('UPDATE phone_otps SET attempts = attempts + 1 WHERE user_id = ?').run(userId);
    throw badRequest('wrong_code');
  }
  deps.db.prepare('UPDATE users SET phone = ?, phone_verified = 1 WHERE id = ?').run(row.phone, userId);
  deps.db.prepare('DELETE FROM phone_otps WHERE user_id = ?').run(userId);
}
