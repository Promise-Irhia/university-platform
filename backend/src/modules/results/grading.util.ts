// Pure grading rules. No database, so they can be tested on their own.
export interface Band { grade: string; minScore: number; points: number; isPass: boolean }

/** The grade for a total score: the highest band whose minimum the score reaches. */
export function gradeFor(total: number, bands: Band[]): Band | null {
  return [...bands].sort((a, b) => b.minScore - a.minScore).find((b) => total >= b.minScore) ?? null;
}

/** Returns a plain-language problem with a grading scale, or null when it is usable. */
export function validateBands(bands: Band[]): string | null {
  if (bands.length < 2) return 'A grading scale needs at least two grades.';
  const grades = new Set<string>(), mins = new Set<number>();
  for (const b of bands) {
    if (!b.grade.trim()) return 'Every grade needs a letter.';
    if (grades.has(b.grade.trim().toUpperCase())) return `The grade ${b.grade} appears twice.`;
    grades.add(b.grade.trim().toUpperCase());
    if (b.minScore < 0 || b.minScore > 100) return `${b.grade}: the minimum score must be between 0 and 100.`;
    if (mins.has(b.minScore)) return `Two grades start at ${b.minScore}.`;
    mins.add(b.minScore);
    if (b.points < 0 || b.points > 10) return `${b.grade}: grade points must be between 0 and 10.`;
  }
  if (!mins.has(0)) return 'The lowest grade must start at 0, so every score gets a grade.';
  const sorted = [...bands].sort((a, b) => b.minScore - a.minScore);
  if (!sorted.some((b) => b.isPass)) return 'At least one grade must count as a pass.';
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i - 1].points < sorted[i].points) return `${sorted[i - 1].grade} is a higher mark than ${sorted[i].grade} but gives fewer grade points.`;
    if (sorted[i - 1].isPass === false && sorted[i].isPass === true) return `${sorted[i].grade} is a lower mark than ${sorted[i - 1].grade}, so it cannot be a pass when ${sorted[i - 1].grade} is a fail.`;
  }
  return null;
}

const half = (n: number) => Math.abs(n * 2 - Math.round(n * 2)) < 1e-9;

/** Marks are entered to the nearest half mark. Returns a problem or null. */
export function checkScore(v: number | null | undefined, max: number, label: string): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || Number.isNaN(v)) return `${label} must be a number.`;
  if (v < 0 || v > max) return `${label} must be between 0 and ${max}.`;
  if (!half(v)) return `${label} can only be in whole or half marks.`;
  return null;
}

/** Total is CA plus exam, and only exists once both are entered. The two maximums add up to 100. */
export const totalOf = (ca: number | null | undefined, exam: number | null | undefined): number | null =>
  ca === null || ca === undefined || exam === null || exam === undefined ? null : Math.round((ca + exam) * 10) / 10;

/** Weighted by credit load: sum(points x credits) / sum(credits), to two decimals. */
export function gpa(items: { points: number; credits: number }[]): number | null {
  const credits = items.reduce((n, i) => n + i.credits, 0);
  if (credits <= 0) return null;
  return Math.round((items.reduce((n, i) => n + i.points * i.credits, 0) / credits) * 100) / 100;
}

export interface CourseResult { courseId: string; code: string; title: string; credits: number; total: number; grade: string; points: number; isPass: boolean; semesterOrder: number }

/** When a course was taken more than once, only the latest attempt counts towards CGPA and credits earned. Earlier attempts stay on the record. */
export function latestAttempts(items: CourseResult[]): CourseResult[] {
  const best = new Map<string, CourseResult>();
  for (const i of [...items].sort((a, b) => a.semesterOrder - b.semesterOrder)) best.set(i.courseId, i);
  return Array.from(best.values());
}

export type Standing = 'GOOD' | 'PROBATION' | 'WITHDRAWAL_REVIEW';
/** Advisory only. Thresholds are set by the university. When neither is set, there is no standing. */
export function standingFor(cgpa: number | null, t: { probationBelow?: number | null; withdrawalBelow?: number | null }): Standing | null {
  const p = t.probationBelow ?? null, w = t.withdrawalBelow ?? null;
  if (cgpa === null || (p === null && w === null)) return null;
  if (w !== null && cgpa < w) return 'WITHDRAWAL_REVIEW';
  if (p !== null && cgpa < p) return 'PROBATION';
  return 'GOOD';
}

/** Checks that the CA and exam marks add up to 100. */
export function checkSplit(caMax: number, examMax: number): string | null {
  if (!Number.isInteger(caMax) || !Number.isInteger(examMax) || caMax < 1 || examMax < 1) return 'Both must be whole numbers above 0.';
  return caMax + examMax === 100 ? null : `CA (${caMax}) and exam (${examMax}) marks must add up to 100.`;
}
