import { attendancePercent } from './attendance-math';

describe('attendancePercent', () => {
  it('counts present and late as attended', () => {
    expect(attendancePercent({ present: 6, late: 2, absent: 2, excused: 0 })).toEqual({ attended: 8, total: 10, percent: 80 });
  });
  it('can treat late as not attended', () => {
    expect(attendancePercent({ present: 6, late: 2, absent: 2, excused: 0 }, false).percent).toBe(60);
  });
  it('leaves excused sessions out of the total', () => {
    expect(attendancePercent({ present: 4, late: 0, absent: 1, excused: 5 }).percent).toBe(80);
  });
  it('is null before any session is counted', () => {
    expect(attendancePercent({ present: 0, late: 0, absent: 0, excused: 3 }).percent).toBeNull();
  });
  it('rounds to one decimal', () => {
    expect(attendancePercent({ present: 2, late: 0, absent: 1, excused: 0 }).percent).toBe(66.7);
  });
});
