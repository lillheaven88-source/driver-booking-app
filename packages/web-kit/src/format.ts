const inr = (fraction: boolean) =>
  new Intl.NumberFormat('en-IN', { minimumFractionDigits: fraction ? 2 : 0, maximumFractionDigits: fraction ? 2 : 0 });

/** 128000 → "₹1,280"; 1250 → "₹12.50"; negative amounts get a minus sign. */
export function formatRupees(paise: number): string {
  const abs = Math.abs(paise);
  const s = `₹${inr(abs % 100 !== 0).format(abs / 100)}`;
  return paise < 0 ? `−${s}` : s;
}

/** 8040000 → "2 h 14 min". */
export function formatDuration(ms: number): string {
  const totalMin = Math.max(0, Math.floor(ms / 60_000));
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  if (h && m) return `${h} h ${m} min`;
  if (h) return `${h} h`;
  return `${m} min`;
}

/** 6130000 → "1:42:10". */
export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

const IST_OFFSET_MS = 330 * 60_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "5 Dec, 9:30 pm" in IST regardless of the device time zone. */
export function formatIstDateTime(ms: number): string {
  const d = new Date(ms + IST_OFFSET_MS);
  const h24 = d.getUTCHours();
  const h = h24 % 12 || 12;
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}, ${h}:${min} ${h24 < 12 ? 'am' : 'pm'}`;
}

/** Start of the IST calendar day containing ms. */
export function istDayStart(ms: number): number {
  const local = ms + IST_OFFSET_MS;
  return local - (((local % 86_400_000) + 86_400_000) % 86_400_000) - IST_OFFSET_MS;
}
