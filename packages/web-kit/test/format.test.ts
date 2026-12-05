import { expect, test } from 'vitest';
import { formatClock, formatDuration, formatIstDateTime, formatRupees } from '../src/format.ts';

test('rupees', () => {
  expect(formatRupees(128000)).toBe('₹1,280');
  expect(formatRupees(1250)).toBe('₹12.50');
  expect(formatRupees(10000000)).toBe('₹1,00,000');
  expect(formatRupees(0)).toBe('₹0');
  expect(formatRupees(-8000)).toBe('−₹80');
});
test('duration', () => {
  expect(formatDuration(8040000)).toBe('2 h 14 min');
  expect(formatDuration(45 * 60_000)).toBe('45 min');
  expect(formatDuration(2 * 3600_000)).toBe('2 h');
  expect(formatDuration(0)).toBe('0 min');
});
test('clock', () => {
  expect(formatClock(6130000)).toBe('1:42:10');
  expect(formatClock(-5)).toBe('0:00:00');
});
test('IST date time', () => expect(formatIstDateTime(Date.UTC(2026, 11, 5, 16, 0))).toBe('5 Dec, 9:30 pm'));
