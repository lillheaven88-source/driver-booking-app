import type { Db } from '../db/index.ts';
import type { Clock } from '../lib/clock.ts';
import { newId } from '../lib/ids.ts';

type EntryType = 'earning' | 'adjustment' | 'payout';

function add(db: Db, clock: Clock, driverId: string, bookingId: string | null, type: EntryType, amountPaise: number, note?: string) {
  db.prepare(
    'INSERT INTO driver_ledger (id, driver_id, booking_id, type, amount_paise, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(newId('led'), driverId, bookingId, type, amountPaise, note ?? null, clock.now());
}

export const recordEarning = (db: Db, clock: Clock, driverId: string, bookingId: string, amountPaise: number) =>
  add(db, clock, driverId, bookingId, 'earning', amountPaise);

export function adjustEarning(db: Db, clock: Clock, driverId: string, bookingId: string, deltaPaise: number, note: string) {
  if (deltaPaise !== 0) add(db, clock, driverId, bookingId, 'adjustment', deltaPaise, note);
}

export const recordPayout = (db: Db, clock: Clock, driverId: string, amountPaise: number, note: string) =>
  add(db, clock, driverId, null, 'payout', amountPaise, note);

export function driverBalance(db: Db, driverId: string) {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(CASE WHEN type != 'payout' THEN amount_paise END), 0) AS earned,
              COALESCE(SUM(CASE WHEN type = 'payout' THEN amount_paise END), 0) AS paid
       FROM driver_ledger WHERE driver_id = ?`,
    )
    .get(driverId) as { earned: number; paid: number };
  return { earnedPaise: r.earned, paidPaise: r.paid, owedPaise: r.earned - r.paid };
}

/** Earnings in [fromMs, toMs) plus the all-time amount still owed, per driver. */
export function owedByDriver(db: Db, fromMs: number, toMs: number) {
  return db
    .prepare(
      `SELECT u.id AS driverId, u.name, u.phone,
         COALESCE(SUM(CASE WHEN l.type != 'payout' AND l.created_at >= ? AND l.created_at < ? THEN l.amount_paise END), 0) AS periodEarnedPaise,
         COALESCE(SUM(CASE WHEN l.type != 'payout' THEN l.amount_paise END), 0) AS earnedPaise,
         COALESCE(SUM(CASE WHEN l.type = 'payout' THEN l.amount_paise END), 0) AS paidPaise
       FROM driver_ledger l JOIN users u ON u.id = l.driver_id
       GROUP BY u.id ORDER BY u.name`,
    )
    .all(fromMs, toMs)
    .map((r) => {
      const x = r as { driverId: string; name: string; phone: string | null; periodEarnedPaise: number; earnedPaise: number; paidPaise: number };
      return { ...x, owedPaise: x.earnedPaise - x.paidPaise };
    });
}

export function ledgerEntries(db: Db, driverId: string, limit = 50) {
  return db
    .prepare(
      'SELECT id, booking_id AS bookingId, type, amount_paise AS amountPaise, note, created_at AS createdAt FROM driver_ledger WHERE driver_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?',
    )
    .all(driverId, limit);
}
