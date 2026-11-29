// TEST DATA ONLY. For a freshly reset database, so you can try the app from scratch.
// Default: one lecturer who teaches all 7 courses, and one student. Add --full for 5 lecturers and 7 students instead.
// It writes the sign-in details to test-accounts.csv.
// It refuses to run if the database already holds accounts that do not look like test accounts, unless you add --force.
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import * as fs from 'fs';
import { IdGenerationService } from '../src/modules/id-generation/id-generation.service';

const prisma = new PrismaClient();
const DAY = 86400000;
const DOMAIN = 'example.com'; // reserved for examples: nobody can receive mail there
const FULL = process.argv.includes('--full');

const ALL_LECTURERS = [
  { first: 'Amina', last: 'Bello', courses: ['CSC101'] },
  { first: 'Chinedu', last: 'Eze', courses: ['CSC102'] },
  { first: 'Funke', last: 'Adeyemi', courses: ['MTH101'] },
  { first: 'Ibrahim', last: 'Musa', courses: ['GST101'] },
  { first: 'Ngozi', last: 'Okafor', courses: ['PHY101', 'CSC104'] },
];
const ALL_STUDENTS = [
  { first: 'Aisha', last: 'Yusuf', prog: 'CSC' }, { first: 'Emeka', last: 'Nwosu', prog: 'CSC' }, { first: 'Hauwa', last: 'Garba', prog: 'CSC' },
  { first: 'Tunde', last: 'Bakare', prog: 'CSC' }, { first: 'Chioma', last: 'Okeke', prog: 'CSC' },
  { first: 'Sani', last: 'Abdullahi', prog: 'CEG' }, { first: 'Blessing', last: 'Udo', prog: 'ACC' },
];
// Default: the first lecturer teaches every course. With --full each lecturer teaches only the courses listed above.
const LECTURERS = FULL ? ALL_LECTURERS : ALL_LECTURERS.slice(0, 1);
const STUDENTS = FULL ? ALL_STUDENTS : ALL_STUDENTS.slice(0, 1);

async function main() {
  const inst = await prisma.institution.findUnique({ where: { code: process.env.INSTITUTION_CODE } });
  if (!inst) throw new Error('No institution found. Run "npm run seed" first (a reset does that for you).');
  const I = inst.id;

  const strangers = await prisma.user.count({ where: { institutionId: I, role: { in: ['STUDENT', 'LECTURER'] }, NOT: { email: { endsWith: `@${DOMAIN}` } } } });
  if (strangers > 0 && !process.argv.includes('--force')) {
    console.error(`Stopped. This database already has ${strangers} student or lecturer account(s) that are not test accounts.`);
    console.error('This script is for a freshly reset test database. If you are sure, run it again with --force.');
    process.exit(1);
  }

  // ───── sample structure ─────
  const faculty = await prisma.faculty.upsert({ where: { institutionId_code: { institutionId: I, code: 'SCI' } }, update: {}, create: { institutionId: I, code: 'SCI', name: 'Faculty of Science (sample)' } });
  const dept = await prisma.department.upsert({ where: { institutionId_code: { institutionId: I, code: 'CSC' } }, update: {}, create: { institutionId: I, facultyId: faculty.id, code: 'CSC', name: 'Computer Science (sample)' } });
  const prog: Record<string, string> = {};
  prog.CSC = (await prisma.programme.upsert({ where: { institutionId_code: { institutionId: I, code: 'BSC-CSC' } }, update: { matricCode: 'CSC' }, create: { institutionId: I, departmentId: dept.id, code: 'BSC-CSC', name: 'B.Sc. Computer Science (sample)', durationYears: 4, matricCode: 'CSC' } })).id;
  const extra: [string, string, string, string, string, string, string][] = [
    ['ENG', 'Faculty of Engineering (sample)', 'CEG', 'Computer Engineering (sample)', 'BENG-CEG', 'B.Eng. Computer Engineering (sample)', 'CEG'],
    ['MGT', 'Faculty of Management Sciences (sample)', 'ACC', 'Accounting (sample)', 'BSC-ACC', 'B.Sc. Accounting (sample)', 'ACC'],
  ];
  for (const [fc, fn, dc, dn, pc, pn, mc] of extra) {
    const f = await prisma.faculty.upsert({ where: { institutionId_code: { institutionId: I, code: fc } }, update: {}, create: { institutionId: I, code: fc, name: fn } });
    const d = await prisma.department.upsert({ where: { institutionId_code: { institutionId: I, code: dc } }, update: {}, create: { institutionId: I, facultyId: f.id, code: dc, name: dn } });
    prog[mc] = (await prisma.programme.upsert({ where: { institutionId_code: { institutionId: I, code: pc } }, update: { matricCode: mc }, create: { institutionId: I, departmentId: d.id, code: pc, name: pn, durationYears: 5, matricCode: mc } })).id;
  }

  const now = new Date();
  const y = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  const session = await prisma.academicSession.upsert({
    where: { institutionId_name: { institutionId: I, name: `${y}/${y + 1}` } }, update: {},
    create: { institutionId: I, name: `${y}/${y + 1}`, startDate: new Date(Date.UTC(y, 8, 1)), endDate: new Date(Date.UTC(y + 1, 7, 31)) },
  });
  await prisma.semester.updateMany({ where: { institutionId: I, isCurrent: true }, data: { isCurrent: false } });
  const window = { registrationOpensAt: new Date(now.getTime() - DAY), registrationClosesAt: new Date(now.getTime() + 60 * DAY), isCurrent: true };
  const semester = await prisma.semester.upsert({
    where: { sessionId_number: { sessionId: session.id, number: 1 } }, update: window,
    create: { institutionId: I, sessionId: session.id, name: 'First Semester', number: 1, startDate: new Date(Date.UTC(y, 8, 15)), endDate: new Date(Date.UTC(y + 1, 0, 31)), ...window },
  });

  const courseDefs: [string, string, number][] = [
    ['CSC101', 'Introduction to Computing', 3], ['CSC102', 'Programming Fundamentals', 3], ['MTH101', 'Calculus I', 3],
    ['GST101', 'Communication Skills', 2], ['PHY101', 'General Physics I', 3], ['CSC104', 'Computing Laboratory', 3],
    ['STA101', 'Introduction to Statistics', 2],
  ];
  const course: Record<string, string> = {};
  for (const [code, title, credits] of courseDefs) {
    course[code] = (await prisma.course.upsert({ where: { institutionId_code: { institutionId: I, code } }, update: {}, create: { institutionId: I, departmentId: dept.id, code, title, credits } })).id;
  }
  await prisma.coursePrerequisite.upsert({ where: { courseId_prerequisiteId: { courseId: course.CSC104, prerequisiteId: course.CSC101 } }, update: {}, create: { courseId: course.CSC104, prerequisiteId: course.CSC101 } });

  const targets: Record<string, 'COMPULSORY' | 'ELECTIVE' | 'OPTIONAL'> = { CSC101: 'COMPULSORY', CSC102: 'COMPULSORY', MTH101: 'COMPULSORY', GST101: 'COMPULSORY', PHY101: 'ELECTIVE', CSC104: 'OPTIONAL', STA101: 'ELECTIVE' };
  const offering: Record<string, string> = {};
  for (const code of Object.keys(targets)) {
    const o = await prisma.courseOffering.upsert({ where: { courseId_semesterId: { courseId: course[code], semesterId: semester.id } }, update: {}, create: { institutionId: I, courseId: course[code], semesterId: semester.id } });
    offering[code] = o.id;
    await prisma.offeringTarget.deleteMany({ where: { offeringId: o.id } });
    await prisma.offeringTarget.create({ data: { offeringId: o.id, programmeId: prog.CSC, level: 100, category: targets[code] } });
  }
  const policy = await prisma.creditLoadPolicy.findFirst({ where: { institutionId: I, semesterId: null, programmeId: null, departmentId: null, level: null, isActive: true } });
  if (!policy) await prisma.creditLoadPolicy.create({ data: { institutionId: I, minCredits: 6, maxCredits: 12 } });

  // ───── people ─────
  const ids = new IdGenerationService(prisma as any, {} as any);
  const rows: string[][] = [['role', 'name', 'email', 'password', 'university_id', 'matric_number', 'courses_or_programme']];
  const yy = String(now.getFullYear() % 100).padStart(2, '0');

  for (let i = 0; i < LECTURERS.length; i++) {
    const p = LECTURERS[i], email = `${p.first}.${p.last}@${DOMAIN}`.toLowerCase(), password = `Lecturer-Test-${i + 1}-2026`;
    let user = await prisma.user.findUnique({ where: { institutionId_email: { institutionId: I, email } } });
    let universityId = '';
    if (!user) {
      await prisma.$transaction(async (tx) => {
        user = await tx.user.create({ data: { institutionId: I, email, passwordHash: await bcrypt.hash(password, 12), role: 'LECTURER', status: 'ACTIVE', mustChangePassword: false } });
        universityId = await ids.generate('LECTURER', I, tx);
        await tx.lecturer.create({ data: { institutionId: I, userId: user!.id, universityId, firstName: p.first, lastName: p.last, departmentId: dept.id } });
      }, { timeout: 20000 });
    }
    const lec = await prisma.lecturer.findFirst({ where: { userId: user!.id } });
    const teaches = FULL ? p.courses : Object.keys(offering);
    for (const code of teaches) {
      await prisma.lecturerCourseAssignment.upsert({
        where: { lecturerId_offeringId: { lecturerId: lec!.id, offeringId: offering[code] } }, update: { isActive: true, endedAt: null },
        create: { institutionId: I, lecturerId: lec!.id, offeringId: offering[code] },
      });
    }
    rows.push(['Lecturer', `${p.first} ${p.last}`, email, password, lec!.universityId, '', teaches.join(' ')]);
  }

  const seq: Record<string, number> = {};
  for (let i = 0; i < STUDENTS.length; i++) {
    const p = STUDENTS[i], email = `${p.first}.${p.last}@${DOMAIN}`.toLowerCase(), password = `Student-Test-${i + 1}-2026`;
    seq[p.prog] = (seq[p.prog] ?? 0) + 1;
    const matric = `${yy}/${p.prog}/${String(seq[p.prog]).padStart(3, '0')}`;
    let user = await prisma.user.findUnique({ where: { institutionId_email: { institutionId: I, email } } });
    if (!user) {
      await prisma.$transaction(async (tx) => {
        user = await tx.user.create({ data: { institutionId: I, email, passwordHash: await bcrypt.hash(password, 12), role: 'STUDENT', status: 'ACTIVE', mustChangePassword: false } });
        const universityId = await ids.generate('STUDENT', I, tx);
        await tx.student.create({ data: { institutionId: I, userId: user!.id, universityId, matricNumber: matric, firstName: p.first, lastName: p.last, programmeId: prog[p.prog], currentLevel: 100 } });
      }, { timeout: 20000 });
    }
    const st = await prisma.student.findFirst({ where: { userId: user!.id } });
    rows.push(['Student', `${p.first} ${p.last}`, email, password, st!.universityId, st!.matricNumber ?? matric, p.prog]);
  }

  const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n');
  fs.writeFileSync('test-accounts.csv', csv, 'utf8');

  const w = [0, 1, 2, 3].map((c) => Math.max(...rows.map((r) => r[c].length)));
  console.log('\nTest accounts (also saved in backend/test-accounts.csv):\n');
  rows.forEach((r, i) => { console.log(r.slice(0, 4).map((c, k) => c.padEnd(w[k])).join('  ')); if (i === 0) console.log('-'.repeat(w.reduce((a, b) => a + b + 2, 0))); });
  console.log(`\nSuper Admin: ${process.env.ADMIN_EMAIL ?? '(the ADMIN_EMAIL you used)'}  (you set its password; you will be asked to change it at first sign-in)`);
  console.log(`Current semester: ${session.name}, ${semester.name}. Registration is open for 60 days. Credit limits 6 to 12.`);
  console.log('Compulsory courses add up to 11 credits, so a student who also picks a 2-credit elective goes over the limit of 12. That lets you test the credit limit and the admin override.');
  console.log(`Created ${LECTURERS.length} lecturer(s) and ${STUDENTS.length} student(s).${FULL ? '' : ' Add --full for 5 lecturers and 7 students.'}`);
  console.log('Tip: set MFA_REQUIRED=false while testing, so lecturers do not each need an authenticator app.');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
