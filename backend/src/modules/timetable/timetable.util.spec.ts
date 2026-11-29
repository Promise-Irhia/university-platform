import { addDays, dayOfWeek, expand, fromMinutes, localDate, overlaps, toMinutes } from './timetable.util';

describe('time helpers', () => {
  it('converts between "HH:mm" and minutes', () => {
    expect(toMinutes('09:30')).toBe(570);
    expect(toMinutes('9:05')).toBe(545);
    expect(toMinutes('24:00')).toBeNull();
    expect(toMinutes('nine')).toBeNull();
    expect(fromMinutes(570)).toBe('09:30');
  });
  it('treats touching classes as not overlapping', () => {
    expect(overlaps(480, 540, 540, 600)).toBe(false);
    expect(overlaps(480, 541, 540, 600)).toBe(true);
    expect(overlaps(480, 600, 500, 520)).toBe(true);
  });
});

describe('dates', () => {
  it('finds the weekday without using the server time zone', () => {
    expect(dayOfWeek('2026-11-16')).toBe(1); // Monday
    expect(dayOfWeek('2026-11-22')).toBe(7); // Sunday
  });
  it('adds days across month and year ends', () => {
    expect(addDays('2026-11-29', 3)).toBe('2026-12-02');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('reads the local calendar date in Nigeria', () => {
    expect(localDate(new Date('2026-11-16T23:30:00Z'))).toBe('2026-11-17'); // already tomorrow in Lagos (UTC+1)
    expect(localDate(new Date('2026-11-16T10:00:00Z'))).toBe('2026-11-16');
  });
});

describe('expand', () => {
  const slot = { id: 's1', offeringId: 'o1', dayOfWeek: 1, startMinute: 480, endMinute: 600, venueId: 'v1', classGroup: null };
  it('lists a weekly class on each matching day', () => {
    const r = expand([slot], [], '2026-11-16', '2026-11-30');
    expect(r.map((x) => x.date)).toEqual(['2026-11-16', '2026-11-23', '2026-11-30']);
    expect(r.every((x) => x.status === 'SCHEDULED')).toBe(true);
  });
  it('shows a cancelled class as cancelled and a moved one with its new time and room', () => {
    const r = expand([slot], [
      { slotId: 's1', date: '2026-11-23', change: 'CANCELLED', newStartMinute: null, newEndMinute: null, newVenueId: null, note: 'Lecturer away' },
      { slotId: 's1', date: '2026-11-30', change: 'MOVED', newStartMinute: 840, newEndMinute: 960, newVenueId: 'v2', note: null },
    ], '2026-11-16', '2026-11-30');
    expect(r[1]).toMatchObject({ date: '2026-11-23', status: 'CANCELLED', note: 'Lecturer away' });
    expect(r[2]).toMatchObject({ date: '2026-11-30', status: 'MOVED', startMinute: 840, endMinute: 960, venueId: 'v2' });
  });
});
