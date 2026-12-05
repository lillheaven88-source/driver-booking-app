import { randomBytes } from 'node:crypto';
import type { Db } from '../db/index.ts';
import type { Clock } from '../lib/clock.ts';
import { toUser, type User, type UserRow } from '../users/repo.ts';

const SESSION_MS = 30 * 24 * 3600_000;

export function createSession(db: Db, userId: string, clock: Clock): string {
  const token = randomBytes(32).toString('base64url');
  const now = clock.now();
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    now,
    now + SESSION_MS,
  );
  return token;
}

export function getSessionUser(db: Db, token: string, clock: Clock): User | null {
  const r = db
    .prepare('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?')
    .get(token, clock.now()) as UserRow | undefined;
  return r ? toUser(r) : null;
}

export function deleteSession(db: Db, token: string) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}
