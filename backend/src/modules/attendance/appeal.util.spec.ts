import { appealProblem, clampDays, withinWindow } from './appeal.util';

describe('appealProblem', () => {
  it('lets an absent student ask for present, late or excused', () => {
    expect(appealProblem('ABSENT', 'PRESENT')).toBeNull();
    expect(appealProblem('ABSENT', 'LATE')).toBeNull();
    expect(appealProblem('ABSENT', 'EXCUSED')).toBeNull();
  });
  it('lets a late student ask for present or excused, but not late again', () => {
    expect(appealProblem('LATE', 'PRESENT')).toBeNull();
    expect(appealProblem('LATE', 'LATE')).toMatch(/already marked late/);
  });
  it('refuses when the mark is already in the student\'s favour', () => {
    expect(appealProblem('PRESENT', 'EXCUSED')).toMatch(/nothing to appeal/);
    expect(appealProblem('EXCUSED', 'PRESENT')).toMatch(/nothing to appeal/);
  });
  it('refuses to ask for absent or anything else', () => {
    expect(appealProblem('LATE', 'ABSENT')).toMatch(/Choose/);
    expect(appealProblem('ABSENT', 'REJECTED')).toMatch(/Choose/);
  });
  it('handles the other unfinished statuses', () => {
    for (const s of ['REJECTED', 'UNDER_REVIEW', 'TEMPORARILY_INVALID', 'LEFT_EARLY', 'PENDING_VERIFICATION']) expect(appealProblem(s, 'PRESENT')).toBeNull();
  });
});

describe('withinWindow', () => {
  const start = new Date('2026-11-10T09:00:00Z');
  it('allows an appeal inside the window and refuses one after it', () => {
    expect(withinWindow(start, new Date('2026-11-17T09:00:00Z'), 7)).toBe(true);
    expect(withinWindow(start, new Date('2026-11-17T09:00:01Z'), 7)).toBe(false);
  });
  it('keeps the setting sensible', () => {
    expect(clampDays(undefined)).toBe(7);
    expect(clampDays(0)).toBe(1);
    expect(clampDays(500)).toBe(60);
    expect(clampDays(14)).toBe(14);
  });
});
