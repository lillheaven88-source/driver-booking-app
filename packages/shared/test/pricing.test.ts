import { describe, expect, test } from 'vitest';
import { driverShare, estimateUpfront, finalPrice, priceBlocks, type PricingSettings } from '../src/index.ts';

const S: PricingSettings = {
  hourlyRatePaise: 20000,
  nightSurchargePerHourPaise: 5000,
  nightStartHour: 22,
  nightEndHour: 6,
  minHours: 2,
  commissionPct: 20,
};

/** epoch ms for 2026-12-<day> h:m in IST (UTC+05:30) */
const ist = (h: number, m: number, day = 5) => Date.UTC(2026, 11, day, h, m) - 330 * 60_000;

describe('pricing', () => {
  test('day trip 2h', () => expect(estimateUpfront(2, ist(12, 0), S).totalPaise).toBe(40000));

  test('2h from 21:30 has 3 night blocks', () => {
    const p = estimateUpfront(2, ist(21, 30), S);
    expect(p.nightBlocks).toBe(3);
    expect(p.totalPaise).toBe(47500);
  });

  test('block starting 21:45 overlaps night', () => expect(priceBlocks(ist(21, 45), 1, S).nightBlocks).toBe(1));

  test('block 05:45-06:15 is night, 06:00-06:30 is not', () => {
    expect(priceBlocks(ist(5, 45), 1, S).nightBlocks).toBe(1);
    expect(priceBlocks(ist(6, 0), 1, S).nightBlocks).toBe(0);
  });

  test('block ending exactly at 22:00 is not night', () => expect(priceBlocks(ist(21, 30), 1, S).nightBlocks).toBe(0));

  test('crosses midnight', () => expect(estimateUpfront(3, ist(23, 0), S).nightBlocks).toBe(6));

  test('overtime rounds up to 30 min', () => expect(finalPrice(2, ist(12, 0), ist(14, 10), S).totalPaise).toBe(50000));

  test('early end charges booked hours', () => expect(finalPrice(2, ist(12, 0), ist(13, 0), S).totalPaise).toBe(40000));

  test('exact end has no overtime', () => expect(finalPrice(2, ist(12, 0), ist(14, 0), S).blocks).toBe(4));

  test('driver share', () => expect(driverShare(50000, 20)).toBe(40000));
});
