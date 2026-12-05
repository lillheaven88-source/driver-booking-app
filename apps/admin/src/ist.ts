const OFFSET = 330 * 60_000;

/** epoch ms → "YYYY-MM-DDTHH:mm" in IST, for <input type="datetime-local">. */
export function toIstInput(ms: number): string {
  return new Date(ms + OFFSET).toISOString().slice(0, 16);
}

/** "YYYY-MM-DDTHH:mm" read as IST → epoch ms (NaN if invalid). */
export function fromIstInput(v: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) return Number.NaN;
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!) - OFFSET;
}

/** "YYYY-MM-DD" (IST day) → epoch ms of its start. */
export const fromIstDate = (v: string) => fromIstInput(`${v}T00:00`);
export const toIstDate = (ms: number) => toIstInput(ms).slice(0, 10);
