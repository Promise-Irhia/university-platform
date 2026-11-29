export const PERMISSIONS = [
  'institution.manage',
  'calendar.manage',
  'course.manage',
  'lecturer.assign',
  'student.read',
  'student.academic',
  'lecturer.read',
  'lecturer.manage',
  'user.suspend',
  'idconfig.read',
  'idconfig.update',
  'audit.read',
  'registration.read',
  'registration.override',
  'attendance.read',
  'admin.manage',
  'approval.decide',
  'timetable.manage',
  'announcement.manage',
  'timetable.approve',
  'grading.manage',
  'results.review',
  'results.approve',
  'results.amend',
] as const;
export type PermissionKey = (typeof PERMISSIONS)[number];

/** Never given to ordinary roles. Only the Super Admin role holds these. */
export const SUPER_ONLY: readonly string[] = ['admin.manage', 'approval.decide'];

export const PERMISSION_INFO: { key: PermissionKey; label: string; description: string }[] = [
  { key: 'institution.manage', label: 'Faculties, departments, programmes', description: 'Add and edit the university structure and matric codes' },
  { key: 'calendar.manage', label: 'Sessions and semesters', description: 'Create them, set the current one, open or close registration' },
  { key: 'course.manage', label: 'Courses, offerings, credit policies', description: 'Manage the catalogue, what is offered, and credit limits' },
  { key: 'lecturer.assign', label: 'Assign lecturers to courses', description: 'Decide who teaches each course offering' },
  { key: 'student.read', label: 'View students', description: 'Search and open student records' },
  { key: 'student.academic', label: 'Edit student academic details', description: 'Programme, level, matric number and course history (needs Super Admin approval)' },
  { key: 'lecturer.read', label: 'View lecturers', description: 'See the lecturer list' },
  { key: 'lecturer.manage', label: 'Add lecturers', description: 'Create lecturer accounts' },
  { key: 'user.suspend', label: 'Suspend and reset students and lecturers', description: 'Suspend, reactivate and reset passwords. Never for administrators.' },
  { key: 'idconfig.read', label: 'View ID formats', description: 'See how IDs are numbered' },
  { key: 'idconfig.update', label: 'Change ID formats', description: 'Change prefixes and numbering for new IDs' },
  { key: 'audit.read', label: 'View the audit log', description: 'See every recorded action' },
  { key: 'registration.read', label: 'Look up course registrations', description: 'See a student\'s registration and credit load' },
  { key: 'registration.override', label: 'Credit limit exceptions', description: 'Raise one student\'s credit limit (needs Super Admin approval)' },
  { key: 'attendance.read', label: 'View attendance reports', description: 'Percentages and downloads for any course' },
  { key: 'admin.manage', label: 'Manage administrators and roles', description: 'Super Admin only' },
  { key: 'approval.decide', label: 'Approve or reject requests', description: 'Super Admin only' },
  { key: 'timetable.manage', label: 'Timetable and venues', description: 'Schedule classes, avoid clashes, cancel or move a class' },
  { key: 'timetable.approve', label: 'Approve and publish timetables', description: 'Final approval of academic and examination timetables, and publishing them. Can be given to a trusted role.' },
  { key: 'grading.manage', label: 'Grading scale and rules', description: 'The grades, the CA and exam marks, and the probation cut-offs' },
  { key: 'results.review', label: 'Review submitted results', description: 'First check of results a lecturer submits. Can send them back.' },
  { key: 'results.approve', label: 'Approve and publish results', description: 'Final approval, and publishing results to students. Can be given to a trusted role.' },
  { key: 'results.amend', label: 'Amend published results', description: 'Correct a result after publication, with a reason (needs Super Admin approval)' },
  { key: 'announcement.manage', label: 'Announcements', description: 'Post to the whole university, a department, a programme or a course, including emergencies' },
];

/** Returns an error message, or null when the list is acceptable for an ordinary role. */
export function checkRolePermissionKeys(keys: string[]): string | null {
  const known = new Set<string>(PERMISSIONS);
  for (const k of keys) {
    if (!known.has(k)) return `Unknown permission: ${k}`;
    if (SUPER_ONLY.includes(k)) return `"${k}" can only belong to the Super Admin.`;
  }
  return null;
}
