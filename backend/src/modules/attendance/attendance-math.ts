export interface Counts { present: number; late: number; absent: number; excused: number }

/**
 * Attendance percentage for one student in one course.
 * Counted sessions = Present + Late + Absent. Excused sessions are left out of the total.
 * Late counts as attended unless the institution says otherwise.
 */
export function attendancePercent(c: Counts, lateCountsAsAttended = true) {
  const total = c.present + c.late + c.absent;
  const attended = c.present + (lateCountsAsAttended ? c.late : 0);
  return { attended, total, percent: total === 0 ? null : Math.round((attended / total) * 1000) / 10 };
}

// Defaults only. Override in Institution.settings.attendancePolicy.
export const REPORT_DEFAULTS = { attendanceThresholdPercent: 75, lateCountsAsAttended: true };
