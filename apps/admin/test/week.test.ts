import { expect, test } from 'vitest';
import { istWeek, shiftWeek } from '../src/week.ts';

const ist = (y: number, mo: number, d: number, h = 0) => Date.UTC(y, mo - 1, d, h) - 330 * 60_000;

test('IST week runs Monday to Monday', () => {
  const w = istWeek(ist(2026, 12, 9, 10)); // Wednesday
  expect(w.from).toBe(ist(2026, 12, 7));
  expect(w.to).toBe(ist(2026, 12, 14));
  expect(w.label).toBe('7 Dec – 13 Dec');
});

test('Sunday late night belongs to the same week; shift moves by weeks', () => {
  const w = istWeek(ist(2026, 12, 13, 23));
  expect(w.from).toBe(ist(2026, 12, 7));
  expect(shiftWeek(w, -1).from).toBe(ist(2026, 11, 30));
});
