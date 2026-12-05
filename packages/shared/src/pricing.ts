export type PricingSettings = {
  hourlyRatePaise: number;
  nightSurchargePerHourPaise: number;
  nightStartHour: number;
  nightEndHour: number;
  minHours: number;
  commissionPct: number;
};

export type PriceBreakdown = {
  blocks: number;
  nightBlocks: number;
  basePaise: number;
  nightPaise: number;
  totalPaise: number;
};

const BLOCK_MS = 30 * 60_000;
const BLOCK_MIN = 30;
const DAY_MIN = 1440;
const IST_OFFSET_MIN = 330;

/** Night window as [start, end) minute ranges within one day. */
function nightRanges(s: PricingSettings): Array<[number, number]> {
  const a = s.nightStartHour * 60;
  const b = s.nightEndHour * 60;
  if (a === b) return [];
  return a < b ? [[a, b]] : [[a, DAY_MIN], [0, b]];
}

function istMinuteOfDay(ms: number): number {
  const m = Math.floor(ms / 60_000) + IST_OFFSET_MIN;
  return ((m % DAY_MIN) + DAY_MIN) % DAY_MIN;
}

function blockIsNight(startMs: number, s: PricingSettings): boolean {
  const m0 = istMinuteOfDay(startMs);
  const m1 = m0 + BLOCK_MIN;
  for (const [a, b] of nightRanges(s)) {
    for (const shift of [0, DAY_MIN]) {
      if (m0 < b + shift && a + shift < m1) return true;
    }
  }
  return false;
}

export function priceBlocks(startMs: number, blocks: number, s: PricingSettings): PriceBreakdown {
  let nightBlocks = 0;
  for (let i = 0; i < blocks; i++) {
    if (blockIsNight(startMs + i * BLOCK_MS, s)) nightBlocks++;
  }
  const basePaise = blocks * (s.hourlyRatePaise / 2);
  const nightPaise = nightBlocks * (s.nightSurchargePerHourPaise / 2);
  return { blocks, nightBlocks, basePaise, nightPaise, totalPaise: Math.round(basePaise + nightPaise) };
}

export function estimateUpfront(hours: number, startMs: number, s: PricingSettings): PriceBreakdown {
  return priceBlocks(startMs, hours * 2, s);
}

export function finalPrice(bookedHours: number, startMs: number, endMs: number, s: PricingSettings): PriceBreakdown {
  const actualBlocks = Math.ceil(Math.max(0, endMs - startMs) / BLOCK_MS);
  return priceBlocks(startMs, Math.max(bookedHours * 2, actualBlocks), s);
}

export function driverShare(totalPaise: number, commissionPct: number): number {
  return Math.floor((totalPaise * (100 - commissionPct)) / 100);
}
