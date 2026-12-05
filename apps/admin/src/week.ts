import { istDayStart } from '@dilber/web-kit';

const DAY = 86_400_000;
const OFFSET = 330 * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export type WeekRange = { from: number; to: number; label: string };

const fmt = (ms: number) => {
  const d = new Date(ms + OFFSET);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

function make(from: number): WeekRange {
  return { from, to: from + 7 * DAY, label: `${fmt(from)} – ${fmt(from + 6 * DAY)}` };
}

/** The Monday-to-Monday week (IST) containing ms. */
export function istWeek(ms: number): WeekRange {
  const day = istDayStart(ms);
  const weekday = new Date(day + OFFSET).getUTCDay(); // 0 = Sunday
  const sinceMonday = (weekday + 6) % 7;
  return make(day - sinceMonday * DAY);
}

export const shiftWeek = (w: WeekRange, n: number) => make(w.from + n * 7 * DAY);
