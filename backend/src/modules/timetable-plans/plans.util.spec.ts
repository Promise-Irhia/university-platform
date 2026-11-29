import { detectConflicts, diffSnaps, EntryView, mapGrid, parseDateStr, parseDayName, parseRangeStr, parseTimeStr } from './plans.util';

describe('reading cells', () => {
  it('reads times in common forms', () => {
    expect(parseTimeStr('08:00')).toBe(480);
    expect(parseTimeStr('8.30')).toBe(510);
    expect(parseTimeStr('2:15 PM')).toBe(855);
    expect(parseTimeStr('12am')).toBe(0);
    expect(parseTimeStr('25:00')).toBeNull();
    expect(parseTimeStr(0.5)).toBe(720);
  });
  it('reads time ranges', () => {
    expect(parseRangeStr('08:00-10:00')).toEqual({ start: 480, end: 600 });
    expect(parseRangeStr('8am - 10am')).toEqual({ start: 480, end: 600 });
    expect(parseRangeStr('9 to 11')).toEqual({ start: 540, end: 660 });
    expect(parseRangeStr('morning')).toBeNull();
  });
  it('reads days and day-first dates', () => {
    expect(parseDayName('Thurs')).toBe(4);
    expect(parseDayName('Sunday')).toBe(7);
    expect(parseDateStr('05/12/2026')).toBe('2026-12-05');
    expect(parseDateStr('Mon, 5 Dec 2026')).toBe('2026-12-05');
    expect(parseDateStr('2026-12-05')).toBe('2026-12-05');
    expect(parseDateStr('31/02/2026')).toBeNull();
    expect(parseDateStr(new Date(Date.UTC(2026, 11, 5)))).toBe('2026-12-05');
  });
});

describe('mapGrid', () => {
  const grid = [
    ['University timetable', '', '', '', ''],
    ['', '', '', '', ''],
    ['Course Code', 'Day', 'Time', 'Venue', 'Group'],
    ['CSC101', 'Monday', '08:00-10:00', 'Hall A', 'A'],
    ['MTH101', 'Tue', '9am - 11am', 'Hall B', ''],
    ['', '', '', '', ''],
    ['PHY101', 'Funday', '10-12', 'Hall A', ''],
  ];
  it('finds the header and reads each row', () => {
    const r = mapGrid(grid, 'ACADEMIC');
    expect(r.headerRow).toBe(3);
    expect(r.rows).toHaveLength(3);
    expect(r.rows[0]).toMatchObject({ code: 'CSC101', dayOfWeek: 1, start: 480, end: 600, venue: 'Hall A', group: 'A', problems: [] });
    expect(r.rows[1]).toMatchObject({ dayOfWeek: 2, start: 540, end: 660 });
  });
  it('explains a bad cell in plain words', () => {
    const bad = mapGrid(grid, 'ACADEMIC').rows[2];
    expect(bad.problems.join(' ')).toMatch(/day "Funday"/);
  });
  it('reports missing columns for an exam grid', () => {
    expect(mapGrid(grid, 'EXAM').missing).toContain('date');
  });
  it('gives up politely when there is no header', () => {
    expect(mapGrid([['a', 'b'], ['c', 'd']], 'ACADEMIC').headerRow).toBe(-1);
  });
});

describe('detectConflicts', () => {
  const E = (o: Partial<EntryView> & { id: string }): EntryView => ({ offeringId: o.id, code: o.id.toUpperCase(), dayOfWeek: 1, date: null, start: 480, end: 600, venueId: null, venueName: null, venueCapacity: null, group: null, ...o });
  const ctx = (o: any = {}) => ({ lecturers: new Map(), staff: new Map(), cohorts: new Map(), students: new Map(), names: new Map(), ...o });

  it('finds a double-booked room but not touching classes', () => {
    const a = E({ id: 'a', venueId: 'v', venueName: 'Hall A' }), b = E({ id: 'b', venueId: 'v', venueName: 'Hall A', start: 540 });
    const c = E({ id: 'c', venueId: 'v', venueName: 'Hall A', start: 600, end: 700 });
    const r = detectConflicts('ACADEMIC', [a, b, c], ctx());
    expect(r.filter((x) => x.type === 'ROOM')).toHaveLength(1);
    expect(r[0].entryIds.sort()).toEqual(['a', 'b']);
  });
  it('finds a lecturer in two places', () => {
    const r = detectConflicts('ACADEMIC', [E({ id: 'a' }), E({ id: 'b' })], ctx({ lecturers: new Map([['a', ['L1']], ['b', ['L1']]]), names: new Map([['L1', 'Dr Obi']]) }));
    expect(r.find((x) => x.type === 'LECTURER')!.message).toMatch(/Dr Obi/);
  });
  it('flags the same programme and level at the same time', () => {
    const r = detectConflicts('ACADEMIC', [E({ id: 'a' }), E({ id: 'b' })], ctx({ cohorts: new Map([['a', ['p|100']], ['b', ['p|100']]]) }));
    expect(r.some((x) => x.type === 'STUDENT_GROUP')).toBe(true);
  });
  it('ignores different days', () => {
    expect(detectConflicts('ACADEMIC', [E({ id: 'a', dayOfWeek: 1 }), E({ id: 'b', dayOfWeek: 2 })], ctx({ lecturers: new Map([['a', ['L']], ['b', ['L']]]) }))).toHaveLength(0);
  });
  it('counts students sitting two exams at once', () => {
    const a = E({ id: 'a', dayOfWeek: null, date: '2026-12-05' }), b = E({ id: 'b', dayOfWeek: null, date: '2026-12-05', start: 540 });
    const r = detectConflicts('EXAM', [a, b], ctx({ students: new Map([['a', new Set(['s1', 's2', 's3'])], ['b', new Set(['s3', 's4'])]]) }));
    expect(r.find((x) => x.type === 'STUDENT')!.message).toMatch(/1 student/);
  });
  it('checks venue capacity across exams sharing a hall', () => {
    const a = E({ id: 'a', dayOfWeek: null, date: '2026-12-05', venueId: 'v', venueName: 'Hall', venueCapacity: 3 });
    const b = E({ id: 'b', dayOfWeek: null, date: '2026-12-05', venueId: 'v', venueName: 'Hall', venueCapacity: 3, start: 500 });
    const r = detectConflicts('EXAM', [a, b], ctx({ students: new Map([['a', new Set(['1', '2'])], ['b', new Set(['3', '4'])]]) }));
    expect(r.some((x) => x.type === 'VENUE_CAPACITY')).toBe(true);
    expect(r.some((x) => x.type === 'ROOM')).toBe(true);
  });
  it('treats an impossible time or missing date as not overridable', () => {
    const r = detectConflicts('EXAM', [E({ id: 'a', dayOfWeek: null, date: null, start: 600, end: 600 })], ctx());
    expect(r.every((x) => x.type === 'INVALID' && !x.overridable)).toBe(true);
    expect(r.length).toBe(2);
  });
});

describe('diffSnaps', () => {
  const s = (key: string, start: number, venue: string | null = 'v') => ({ key, label: key, start, end: start + 120, venueId: venue, people: '' });
  it('lists added, removed and changed classes', () => {
    const d = diffSnaps([s('a', 480), s('b', 600), s('c', 700)], [s('a', 540), s('b', 600), s('d', 800)]);
    expect(d).toMatchObject({ added: 1, removed: 1, changed: 1 });
    expect(d.lines.join('|')).toMatch(/Changed a: 08:00-10:00 to 09:00-11:00/);
  });
  it('reports no change for identical versions', () => {
    expect(diffSnaps([s('a', 480)], [s('a', 480)])).toMatchObject({ added: 0, removed: 0, changed: 0 });
  });
});
