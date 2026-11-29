import { overlaps, parseDate } from '../timetable/timetable.util';

export type Kind = 'ACADEMIC' | 'EXAM';

// ───────────── reading messy spreadsheet cells ─────────────
const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** "08:00", "8.30", "8am", "2:15 PM", an Excel time (Date or fraction of a day) -> minutes after midnight. */
export function parseTimeStr(raw: unknown): number | null {
  if (raw instanceof Date) return raw.getUTCHours() * 60 + raw.getUTCMinutes();
  if (typeof raw === 'number') return raw >= 0 && raw < 1 ? Math.round(raw * 24 * 60) : null;
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(norm(raw).replace(/\./g, ':'));
  if (!m) return null;
  let h = +m[1];
  const mi = m[2] ? +m[2] : 0;
  if (m[3]) { if (h < 1 || h > 12) return null; if (m[3] === 'pm' && h < 12) h += 12; if (m[3] === 'am' && h === 12) h = 0; }
  return h > 23 || mi > 59 ? null : h * 60 + mi;
}

/** "08:00-10:00", "8am - 10am", "8 to 10" */
export function parseRangeStr(raw: unknown): { start: number; end: number } | null {
  const parts = norm(raw).replace(/\./g, ':').split(/\s*(?:-|–|—|\bto\b)\s*/);
  if (parts.length !== 2) return null;
  const a = parseTimeStr(parts[0]), b = parseTimeStr(parts[1]);
  return a === null || b === null ? null : { start: a, end: b };
}

const DAYS: Record<string, number> = { mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3, thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6, sun: 7, sunday: 7 };
export const parseDayName = (raw: unknown): number | null => DAYS[norm(raw).replace(/\.$/, '')] ?? null;

/** Dates are read day-first, as is usual in Nigeria: 05/12/2026 is 5 December. Returns "YYYY-MM-DD" or null. */
export function parseDateStr(raw: unknown): string | null {
  if (raw instanceof Date) return isNaN(raw.getTime()) ? null : `${raw.getUTCFullYear()}-${pad(raw.getUTCMonth() + 1)}-${pad(raw.getUTCDate())}`;
  let s = norm(raw).replace(/^[a-z]+,?\s+(?=\d)/, ''); // drop a leading weekday name
  let y: number, m: number, d: number;
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (r) { y = +r[1]; m = +r[2]; d = +r[3]; }
  else if ((r = /^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/.exec(s))) { d = +r[1]; m = +r[2]; y = +r[3]; }
  else if ((r = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?,?\s+(\d{4})$/.exec(s))) { d = +r[1]; m = MONTHS.indexOf(r[2].slice(0, 3)) + 1; y = +r[3]; if (m === 0) return null; }
  else return null;
  const iso = `${y}-${pad(m)}-${pad(d)}`;
  return parseDate(iso) ? iso : null;
}

// ───────────── finding the columns ─────────────
const HEADERS: Record<string, string[]> = {
  code: ['course code', 'code', 'course', 'course id', 'subject code', 'subject'],
  day: ['day', 'weekday', 'day of week'],
  date: ['date', 'exam date'],
  time: ['time', 'period'],
  start: ['start', 'start time', 'from', 'begin'],
  end: ['end', 'end time', 'to', 'finish'],
  venue: ['venue', 'room', 'hall', 'location', 'classroom'],
  group: ['group', 'class group', 'student group', 'programme', 'program', 'level', 'class', 'cohort'],
  staff: ['invigilator', 'invigilators', 'supervisor', 'supervisors', 'lecturer', 'lecturers', 'staff'],
};
const fieldOf = (h: string): string | null => { const n = norm(h); return Object.keys(HEADERS).find((f) => HEADERS[f].includes(n)) ?? null; };

export interface RawRow {
  rowNumber: number; code: string; dayOfWeek: number | null; date: string | null; start: number | null; end: number | null;
  venue: string; group: string; staff: string[]; problems: string[];
}

/** Finds the header row, then turns every row beneath it into a RawRow with plain-language problems. */
export function mapGrid(grid: unknown[][], kind: Kind): { headerRow: number; rows: RawRow[]; missing: string[] } {
  let headerRow = -1, cols: Record<string, number> = {};
  for (let r = 0; r < Math.min(grid.length, 20); r++) {
    const found: Record<string, number> = {};
    (grid[r] ?? []).forEach((c, i) => { const f = fieldOf(String(c ?? '')); if (f && found[f] === undefined) found[f] = i; });
    if (found.code !== undefined && Object.keys(found).length >= 3) { headerRow = r; cols = found; break; }
  }
  if (headerRow < 0) return { headerRow: -1, rows: [], missing: ['a header row with a course code column and at least two more columns (day or date, time, venue)'] };
  const need = kind === 'EXAM' ? ['date'] : ['day'];
  const missing = need.filter((f) => cols[f] === undefined);
  if (cols.time === undefined && (cols.start === undefined || cols.end === undefined)) missing.push('time (or start and end)');
  const rows: RawRow[] = [];
  for (let r = headerRow + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const cell = (f: string) => (cols[f] === undefined ? undefined : row[cols[f]]);
    const code = String(cell('code') ?? '').trim();
    if (!row.some((c) => String(c ?? '').trim() !== '')) continue; // blank line
    if (!code) continue;
    const problems: string[] = [];
    let start: number | null = null, end: number | null = null;
    if (cols.time !== undefined && cell('time') !== undefined && String(cell('time')).trim() !== '') {
      const rg = parseRangeStr(cell('time'));
      if (rg) { start = rg.start; end = rg.end; } else problems.push(`Could not read the time "${cell('time')}". Use a form like 08:00-10:00.`);
    } else {
      start = parseTimeStr(cell('start')); end = parseTimeStr(cell('end'));
      if (start === null) problems.push('Missing or unreadable start time.');
      if (end === null) problems.push('Missing or unreadable end time.');
    }
    let dayOfWeek: number | null = null, date: string | null = null;
    if (kind === 'ACADEMIC') { dayOfWeek = parseDayName(cell('day')); if (dayOfWeek === null) problems.push(`Could not read the day "${cell('day') ?? ''}".`); }
    else { date = parseDateStr(cell('date')); if (date === null) problems.push(`Could not read the date "${cell('date') instanceof Date ? 'a date cell' : cell('date') ?? ''}". Use a form like 05/12/2026.`); }
    rows.push({
      rowNumber: r + 1, code, dayOfWeek, date, start, end, venue: String(cell('venue') ?? '').trim(), group: String(cell('group') ?? '').trim(),
      staff: String(cell('staff') ?? '').split(/[,;\n&]+/).map((s) => s.trim()).filter(Boolean), problems,
    });
  }
  return { headerRow: headerRow + 1, rows, missing };
}

// ───────────── clashes ─────────────
export interface EntryView {
  id: string; offeringId: string; code: string; dayOfWeek: number | null; date: string | null; start: number; end: number;
  venueId: string | null; venueName: string | null; venueCapacity: number | null; group: string | null;
}
export interface ConflictCtx {
  lecturers: Map<string, string[]>;        // offering -> its lecturers
  staff: Map<string, string[]>;            // entry -> named invigilators or supervisors
  cohorts: Map<string, string[]>;          // offering -> "programmeId|level"
  students: Map<string, Set<string>>;      // offering -> registered students
  names: Map<string, string>;              // lecturer -> name
}
export interface Conflict { key: string; type: 'LECTURER' | 'ROOM' | 'STUDENT' | 'STUDENT_GROUP' | 'VENUE_CAPACITY' | 'INVALID'; entryIds: string[]; message: string; overridable: boolean }

export function detectConflicts(kind: Kind, entries: EntryView[], ctx: ConflictCtx): Conflict[] {
  const out = new Map<string, Conflict>();
  const add = (c: Conflict) => { if (!out.has(c.key)) out.set(c.key, c); };
  const people = (e: EntryView) => new Set([...(ctx.lecturers.get(e.offeringId) ?? []), ...(ctx.staff.get(e.id) ?? [])]);
  const sameDay = (a: EntryView, b: EntryView) => (kind === 'ACADEMIC' ? a.dayOfWeek !== null && a.dayOfWeek === b.dayOfWeek : a.date !== null && a.date === b.date);
  const when = (e: EntryView) => `${String(Math.floor(e.start / 60)).padStart(2, '0')}:${String(e.start % 60).padStart(2, '0')}`;

  for (const e of entries) {
    if (e.start >= e.end || e.end - e.start < 15) add({ key: `INVALID:${e.id}:time`, type: 'INVALID', entryIds: [e.id], overridable: false, message: `${e.code}: a class must last at least 15 minutes and end after it starts.` });
    if (kind === 'ACADEMIC' && e.dayOfWeek === null) add({ key: `INVALID:${e.id}:day`, type: 'INVALID', entryIds: [e.id], overridable: false, message: `${e.code}: no day of the week.` });
    if (kind === 'EXAM' && (e.date === null || !parseDate(e.date))) add({ key: `INVALID:${e.id}:date`, type: 'INVALID', entryIds: [e.id], overridable: false, message: `${e.code}: no valid examination date.` });
  }

  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      const a = entries[i], b = entries[j];
      if (!sameDay(a, b) || !overlaps(a.start, a.end, b.start, b.end)) continue;
      const ids = [a.id, b.id].sort();
      const pair = `${a.code} and ${b.code} (from ${when(a)})`;
      if (a.venueId && a.venueId === b.venueId) add({ key: `ROOM:${ids.join('+')}`, type: 'ROOM', entryIds: ids, overridable: true, message: `${a.venueName ?? 'A venue'} is booked for ${pair} at the same time.` });
      const pb = people(b);
      for (const p of people(a)) if (pb.has(p)) add({ key: `LECTURER:${p}:${ids.join('+')}`, type: 'LECTURER', entryIds: ids, overridable: true, message: `${ctx.names.get(p) ?? 'A lecturer'} is assigned to ${pair} at the same time.` });
      if (a.offeringId === b.offeringId) {
        if ((a.group ?? '') === (b.group ?? '')) add({ key: `STUDENT_GROUP:${ids.join('+')}`, type: 'STUDENT_GROUP', entryIds: ids, overridable: true, message: `${a.code} is scheduled twice at the same time.` });
        continue;
      }
      let shared = 0;
      if (kind === 'EXAM') { const sa = ctx.students.get(a.offeringId), sb = ctx.students.get(b.offeringId); if (sa && sb) for (const s of sa) if (sb.has(s)) shared++; }
      if (shared > 0) add({ key: `STUDENT:${ids.join('+')}`, type: 'STUDENT', entryIds: ids, overridable: true, message: `${shared} student(s) are registered for both ${pair}.` });
      else {
        const ca = new Set(ctx.cohorts.get(a.offeringId) ?? []);
        if ((ctx.cohorts.get(b.offeringId) ?? []).some((c) => ca.has(c))) add({ key: `STUDENT_GROUP:${ids.join('+')}`, type: 'STUDENT_GROUP', entryIds: ids, overridable: true, message: `${pair} are for the same programme and level at the same time.` });
      }
    }
  }

  if (kind === 'EXAM') {
    for (const e of entries) {
      if (!e.venueId || e.venueCapacity === null || e.date === null) continue;
      const group = entries.filter((x) => x.venueId === e.venueId && x.date === e.date && overlaps(e.start, e.end, x.start, x.end));
      const all = new Set<string>();
      group.forEach((x) => ctx.students.get(x.offeringId)?.forEach((s) => all.add(s)));
      if (all.size > e.venueCapacity) {
        const ids = group.map((x) => x.id).sort();
        add({ key: `VENUE_CAPACITY:${ids.join('+')}`, type: 'VENUE_CAPACITY', entryIds: ids, overridable: true, message: `${e.venueName} seats ${e.venueCapacity}, but ${all.size} students are scheduled there at the same time (${group.map((x) => x.code).join(', ')}).` });
      }
    }
  }
  return Array.from(out.values()).sort((a, b) => a.type.localeCompare(b.type) || a.key.localeCompare(b.key));
}

// ───────────── what changed between versions ─────────────
export interface Snap { key: string; label: string; start: number; end: number; venueId: string | null; people: string }
const hm = (m: number) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;

export function diffSnaps(prev: Snap[], next: Snap[]) {
  const p = new Map(prev.map((s) => [s.key, s])), n = new Map(next.map((s) => [s.key, s]));
  const lines: string[] = [];
  let added = 0, removed = 0, changed = 0;
  for (const s of next) {
    const o = p.get(s.key);
    if (!o) { added++; lines.push(`Added ${s.label} ${hm(s.start)}-${hm(s.end)}`); }
    else if (o.start !== s.start || o.end !== s.end || o.venueId !== s.venueId || o.people !== s.people) { changed++; lines.push(`Changed ${s.label}: ${hm(o.start)}-${hm(o.end)} to ${hm(s.start)}-${hm(s.end)}${o.venueId !== s.venueId ? ', venue changed' : ''}${o.people !== s.people ? ', people changed' : ''}`); }
  }
  for (const o of prev) if (!n.has(o.key)) { removed++; lines.push(`Removed ${o.label} ${hm(o.start)}-${hm(o.end)}`); }
  return { added, removed, changed, lines: lines.slice(0, 60) };
}
