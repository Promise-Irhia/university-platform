import { Band, checkScore, checkSplit, CourseResult, gpa, gradeFor, latestAttempts, standingFor, totalOf, validateBands } from './grading.util';

// The scale the university gave: A from 70, B from 60, C from 50, D from 45, below 45 is F. No E.
const SCALE: Band[] = [
  { grade: 'A', minScore: 70, points: 5, isPass: true }, { grade: 'B', minScore: 60, points: 4, isPass: true },
  { grade: 'C', minScore: 50, points: 3, isPass: true }, { grade: 'D', minScore: 45, points: 2, isPass: true },
  { grade: 'F', minScore: 0, points: 0, isPass: false },
];

describe('gradeFor (the university scale)', () => {
  const g = (n: number) => gradeFor(n, SCALE)!.grade;
  it('grades at and just around each boundary', () => {
    expect([100, 70, 69.5, 60, 59.5, 50, 49.5, 45, 44.5, 44, 0].map(g)).toEqual(['A', 'A', 'B', 'B', 'C', 'C', 'D', 'D', 'F', 'F', 'F']);
  });
  it('treats D as the lowest pass and has no E', () => {
    expect(gradeFor(45, SCALE)!.isPass).toBe(true);
    expect(gradeFor(44, SCALE)!.isPass).toBe(false);
    expect(SCALE.some((b) => b.grade === 'E')).toBe(false);
  });
});

describe('validateBands', () => {
  it('accepts the university scale', () => expect(validateBands(SCALE)).toBeNull());
  it('rejects a scale with no zero band', () => expect(validateBands(SCALE.filter((b) => b.grade !== 'F'))).toMatch(/start at 0/));
  it('rejects duplicate grades and duplicate starts', () => {
    expect(validateBands([...SCALE, { grade: 'a', minScore: 20, points: 1, isPass: false }])).toMatch(/twice/);
    expect(validateBands([...SCALE, { grade: 'E', minScore: 45, points: 1, isPass: false }])).toMatch(/start at 45/);
  });
  it('rejects points that go the wrong way, or a pass below a fail', () => {
    expect(validateBands([{ grade: 'A', minScore: 50, points: 1, isPass: true }, { grade: 'F', minScore: 0, points: 3, isPass: false }])).toMatch(/fewer grade points/);
    expect(validateBands([{ grade: 'A', minScore: 50, points: 2, isPass: false }, { grade: 'F', minScore: 0, points: 0, isPass: true }])).toMatch(/cannot be a pass/);
  });
  it('needs a pass grade', () => expect(validateBands([{ grade: 'A', minScore: 50, points: 2, isPass: false }, { grade: 'F', minScore: 0, points: 0, isPass: false }])).toMatch(/pass/));
});

describe('scores', () => {
  it('accepts whole and half marks within the limit', () => {
    expect(checkScore(27.5, 30, 'CA')).toBeNull();
    expect(checkScore(null, 30, 'CA')).toBeNull();
  });
  it('rejects out of range and odd decimals', () => {
    expect(checkScore(31, 30, 'CA')).toMatch(/between 0 and 30/);
    expect(checkScore(-1, 30, 'CA')).toMatch(/between/);
    expect(checkScore(12.3, 30, 'CA')).toMatch(/half marks/);
  });
  it('only totals once both marks exist', () => {
    expect(totalOf(25, 40)).toBe(65);
    expect(totalOf(25, null)).toBeNull();
    expect(totalOf(12.5, 40.5)).toBe(53);
  });
  it('checks the CA and exam split adds to 100', () => {
    expect(checkSplit(30, 70)).toBeNull();
    expect(checkSplit(40, 70)).toMatch(/add up to 100/);
    expect(checkSplit(0, 100)).toMatch(/above 0/);
  });
});

describe('gpa and cgpa', () => {
  it('weights by credits', () => expect(gpa([{ points: 5, credits: 3 }, { points: 2, credits: 1 }])).toBe(4.25));
  it('is null without credits', () => expect(gpa([])).toBeNull());
  const R = (courseId: string, points: number, isPass: boolean, order: number, credits = 3): CourseResult => ({ courseId, code: courseId, title: courseId, credits, total: 0, grade: 'x', points, isPass, semesterOrder: order });
  it('counts only the latest attempt of a repeated course', () => {
    const items = [R('MTH101', 0, false, 1), R('CSC101', 5, true, 1), R('MTH101', 3, true, 2)];
    const latest = latestAttempts(items);
    expect(latest).toHaveLength(2);
    expect(latest.find((x) => x.courseId === 'MTH101')!.points).toBe(3);
    expect(gpa(latest)).toBe(4);
  });
});

describe('standing', () => {
  it('is not shown until the university sets a threshold', () => expect(standingFor(1.0, {})).toBeNull());
  it('uses the thresholds the university set', () => {
    const t = { probationBelow: 1.5, withdrawalBelow: 1.0 };
    expect(standingFor(2.0, t)).toBe('GOOD');
    expect(standingFor(1.2, t)).toBe('PROBATION');
    expect(standingFor(0.8, t)).toBe('WITHDRAWAL_REVIEW');
    expect(standingFor(null, t)).toBeNull();
  });
});
