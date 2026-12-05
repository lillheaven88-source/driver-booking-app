import { finalPrice } from '@dilber/shared';
import type { Booking } from './types.ts';

/** Display-only estimate of extra time while a trip runs; the server computes the real bill. */
export function liveExtra(b: Pick<Booking, 'hoursBooked' | 'startedAt' | 'upfrontPaise' | 'pricing'>, now: number) {
  if (b.startedAt == null) return { overMs: 0, extraPaise: 0 };
  const overMs = Math.max(0, now - b.startedAt - b.hoursBooked * 3600_000);
  const price = finalPrice(b.hoursBooked, b.startedAt, now, b.pricing);
  return { overMs, extraPaise: Math.max(0, price.totalPaise - b.upfrontPaise) };
}

/** Billed duration: at least the booked hours, rounded up to 30-minute blocks. */
export function billedMs(b: Pick<Booking, 'hoursBooked' | 'startedAt' | 'endedAt'>) {
  if (b.startedAt == null || b.endedAt == null) return b.hoursBooked * 3600_000;
  const blocks = Math.max(b.hoursBooked * 2, Math.ceil((b.endedAt - b.startedAt) / 1_800_000));
  return blocks * 1_800_000;
}
