// Who may appeal what. Pure functions, so they can be tested on their own.
export const APPEAL_TARGETS = ['PRESENT', 'LATE', 'EXCUSED'] as const;
export const DEFAULT_APPEAL_DAYS = 7;

/** A plain-language problem with the appeal, or null when it is allowed. */
export function appealProblem(current: string, requested: string): string | null {
  if (!(APPEAL_TARGETS as readonly string[]).includes(requested)) return 'Choose Present, Late or Excused.';
  if (current === 'PRESENT' || current === 'EXCUSED') return 'This class already counts in your favour, so there is nothing to appeal.';
  if (current === requested) return `This class is already marked ${requested.toLowerCase()}.`;
  return null;
}

/** An appeal must come soon after the class. */
export function withinWindow(sessionStart: Date, now: Date, days: number): boolean {
  return now.getTime() - sessionStart.getTime() <= days * 86400000;
}

export const clampDays = (n: unknown): number => {
  const v = typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : DEFAULT_APPEAL_DAYS;
  return Math.min(60, Math.max(1, v));
};
