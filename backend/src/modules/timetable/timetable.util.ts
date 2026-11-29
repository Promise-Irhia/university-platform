// Pure date and clash logic. Dates are plain "YYYY-MM-DD" strings in the institution's local time,
// so nothing depends on the server's own time zone.
export const pad = (n: number) => String(n).padStart(2, '0');
export const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

export const fromMinutes = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
export function toMinutes(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec((s ?? '').trim());
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  return h <= 23 && mi <= 59 ? h * 60 + mi : null;
}
/** Two time ranges overlap when each starts before the other ends. Touching ends do not overlap. */
export const overlaps = (aS: number, aE: number, bS: number, bE: number) => aS < bE && bS < aE;

export function parseDate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '');
  if (!m) return null;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
}
/** 1 = Monday ... 7 = Sunday */
export function dayOfWeek(s: string): number {
  const w = parseDate(s)!.getUTCDay();
  return w === 0 ? 7 : w;
}
export function addDays(s: string, n: number): string {
  const d = parseDate(s)!;
  d.setUTCDate(d.getUTCDate() + n);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}
/** The calendar date in the institution's time zone (Nigeria by default), for any moment in time. */
export function localDate(d: Date, tz = 'Africa/Lagos'): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export interface SlotLike { id: string; offeringId: string; dayOfWeek: number; startMinute: number; endMinute: number; venueId: string | null; classGroup: string | null }
export interface ExceptionLike { slotId: string; date: string; change: 'CANCELLED' | 'MOVED'; newStartMinute: number | null; newEndMinute: number | null; newVenueId: string | null; note: string | null }
export interface Occurrence {
  date: string; slotId: string; offeringId: string; startMinute: number; endMinute: number;
  venueId: string | null; classGroup: string | null; status: 'SCHEDULED' | 'CANCELLED' | 'MOVED'; note: string | null;
}

/** Turns weekly slots plus one-off changes into the actual classes between two dates (inclusive). */
export function expand(slots: SlotLike[], exceptions: ExceptionLike[], from: string, to: string): Occurrence[] {
  const ex = new Map(exceptions.map((e) => [`${e.slotId}|${e.date}`, e]));
  const out: Occurrence[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const dow = dayOfWeek(d);
    for (const s of slots) {
      if (s.dayOfWeek !== dow) continue;
      const e = ex.get(`${s.id}|${d}`);
      const base = { date: d, slotId: s.id, offeringId: s.offeringId, classGroup: s.classGroup };
      if (e?.change === 'CANCELLED') out.push({ ...base, startMinute: s.startMinute, endMinute: s.endMinute, venueId: s.venueId, status: 'CANCELLED', note: e.note });
      else if (e?.change === 'MOVED') out.push({ ...base, startMinute: e.newStartMinute ?? s.startMinute, endMinute: e.newEndMinute ?? s.endMinute, venueId: e.newVenueId ?? s.venueId, status: 'MOVED', note: e.note });
      else out.push({ ...base, startMinute: s.startMinute, endMinute: s.endMinute, venueId: s.venueId, status: 'SCHEDULED', note: null });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.startMinute - b.startMinute);
}
