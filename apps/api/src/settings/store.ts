import type { PricingSettings } from '@dilber/shared';
import { z } from 'zod';
import type { Db } from '../db/index.ts';

export type Settings = PricingSettings & {
  matchRadiiKm: number[];
  matchBatchSize: number;
  offerWindowSec: number;
  matchTimeoutSec: number;
  locationStaleSec: number;
  dropoutStaleSec: number;
  autoEndExtraHours: number;
  upfrontStartOffsetMin: number;
};

export const DEFAULT_SETTINGS: Settings = {
  hourlyRatePaise: 20000,
  nightSurchargePerHourPaise: 5000,
  nightStartHour: 22,
  nightEndHour: 6,
  minHours: 2,
  commissionPct: 20,
  matchRadiiKm: [3, 5, 8],
  matchBatchSize: 5,
  offerWindowSec: 30,
  matchTimeoutSec: 120,
  locationStaleSec: 120,
  dropoutStaleSec: 300,
  autoEndExtraHours: 4,
  upfrontStartOffsetMin: 30,
};

const posInt = z.number().int().positive();
const hour = z.number().int().min(0).max(23);

export const SettingsPatch = z
  .object({
    hourlyRatePaise: posInt,
    nightSurchargePerHourPaise: z.number().int().min(0),
    nightStartHour: hour,
    nightEndHour: hour,
    minHours: z.number().int().min(1).max(12),
    commissionPct: z.number().min(0).max(100),
    matchRadiiKm: z
      .array(z.number().positive())
      .min(1)
      .refine((a) => a.every((v, i) => i === 0 || v > a[i - 1]!), 'radii must be ascending'),
    matchBatchSize: posInt,
    offerWindowSec: posInt,
    matchTimeoutSec: posInt,
    locationStaleSec: posInt,
    dropoutStaleSec: posInt,
    autoEndExtraHours: posInt,
    upfrontStartOffsetMin: z.number().int().min(0),
  })
  .strict()
  .partial();

export function getSettings(db: Db): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in DEFAULT_SETTINGS) s[r.key] = JSON.parse(r.value);
  return s as Settings;
}

export function updateSettings(db: Db, patch: unknown): Settings {
  const p = SettingsPatch.parse(patch);
  const stmt = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  for (const [k, v] of Object.entries(p)) stmt.run(k, JSON.stringify(v));
  return getSettings(db);
}
