// SAMPLE DATA ONLY, for testing. Not real institutional data. Safe to run more than once.
import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { IdGenerationService } from '../src/modules/id-generation/id-generation.service';

const prisma = new PrismaClient();
const DAY = 86400000;

async function main() {
  const inst = await prisma.institution.findUnique({ where: { code: process.env.INSTITUTION_CODE } });
  if (!inst) throw new Error('Run "npm run setup" first.');
  const I = inst.id;

  const faculty = await prisma.faculty.upsert({
    where: { institutionId_code: { institutionId: I, code: 'SCI' } }, update: {},
    create: { institutionId: I, code: 'SCI', name: 'Faculty of Science (sample)' },
  });
  const dept = await prisma.department.upsert({
    where: { institutionId_code: { institutionId: I, code: 'CSC' } }, update: {},
    create: { institutionId: I, facultyId: faculty.id, code: 'CSC', name: 'Computer Science (sample)' },
  });
  const prog = await prisma.programme.upsert({
    where: { institutionId_code: { institutionId: I, code: 'BSC-CSC' } }, update: { matricCode: 'CSC' },
    create: { institutionId: I, departmentId: dept.id, code: 'BSC-CSC', name: 'B.Sc. Computer Science (sample)', durationYears: 4, matricCode: 'CSC' },
  });
  // More sample programmes so you can try matric-number auto-detection (e.g. 19/CEG/001, 19/ACC/002).
  const extra: [string, string, string, string, string, string, string][] = [
    ['ENG', 'Faculty of Engineering (sample)', 'CEG', 'Computer Engineering (sample)', 'BENG-CEG', 'B.Eng. Computer Engineering (sample)', 'CEG'],
    ['MGT', 'Faculty of Management Sciences (sample)', 'ACC', 'Accounting (sample)', 'BSC-ACC', 'B.Sc. Accounting (sample)', 'ACC'],
  ];
  for (const [fc, fn, dc, dn, pc, pn, mc] of extra) {
    const f = await prisma.faculty.upsert({ where: { institutionId_code: { institutionId: I, code: fc } }, update: {}, create: { institutionId: I, code: fc, name: fn } });
    const d = await prisma.department.upsert({ where: { institutionId_code: { institutionId: I, code: dc } }, update: {}, create: { institutionId: I, facultyId: f.id, code: dc, name: dn } });
    await prisma.programme.upsert({
      where: { institutionId_code: { institutionId: I, code: pc } }, update: { matricCode: mc },
      create: { institutionId: I, departmentId: d.id, code: pc, name: pn, durationYears: 5, matricCode: mc },
    });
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
    ['CSC101', 'Introduction to Computing', 3], ['CSC102', 'Programming Fundamentals', 3],
    ['MTH101', 'Calculus I', 3], ['GST101', 'Communication Skills', 2],
    ['PHY101', 'General Physics I', 3], ['CSC104', 'Computing Laboratory', 3], ['MTH099', 'Remedial Mathematics', 2],
  ];
  const course: Record<string, string> = {};
  for (const [code, title, credits] of courseDefs) {
    const c = await prisma.course.upsert({
      where: { institutionId_code: { institutionId: I, code } }, update: {},
      create: { institutionId: I, departmentId: dept.id, code, title, credits },
    });
    course[code] = c.id;
  }
  await prisma.coursePrerequisite.upsert({
    where: { courseId_prerequisiteId: { courseId: course['CSC104'], prerequisiteId: course['CSC101'] } }, update: {},
    create: { courseId: course['CSC104'], prerequisiteId: course['CSC101'] },
  });

  const targets: Record<string, 'COMPULSORY' | 'ELECTIVE' | 'OPTIONAL' | null> = {
    CSC101: 'COMPULSORY', CSC102: 'COMPULSORY', MTH101: 'COMPULSORY', GST101: 'COMPULSORY',
    PHY101: 'ELECTIVE', CSC104: 'OPTIONAL', MTH099: null, // MTH099 is offered, but only visible to students who failed it
  };
  const offering: Record<string, string> = {};
  for (const code of Object.keys(targets)) {
    const o = await prisma.courseOffering.upsert({
      where: { courseId_semesterId: { courseId: course[code], semesterId: semester.id } }, update: {},
      create: { institutionId: I, courseId: course[code], semesterId: semester.id },
    });
    offering[code] = o.id;
    await prisma.offeringTarget.deleteMany({ where: { offeringId: o.id } });
    if (targets[code]) await prisma.offeringTarget.create({ data: { offeringId: o.id, programmeId: prog.id, level: 100, category: targets[code]! } });
  }

  // Deliberately tight so you can test the limit and the admin override: compulsory = 11 credits.
  const policyExists = await prisma.creditLoadPolicy.findFirst({ where: { institutionId: I, semesterId: null, programmeId: null, departmentId: null, level: null, isActive: true } });
  if (!policyExists) await prisma.creditLoadPolicy.create({ data: { institutionId: I, minCredits: 6, maxCredits: 12 } });

  const fixed = await prisma.student.updateMany({ where: { institutionId: I, programmeId: null }, data: { programmeId: prog.id, currentLevel: 100 } });

  const first = await prisma.student.findFirst({ where: { institutionId: I }, orderBy: { createdAt: 'asc' } });
  if (first) {
    const has = await prisma.studentCourseHistory.findFirst({ where: { studentId: first.id, courseId: course['MTH099'] } });
    if (!has) await prisma.studentCourseHistory.create({ data: { institutionId: I, studentId: first.id, courseId: course['MTH099'], sessionLabel: `${y - 1}/${y}`, outcome: 'FAILED' } });
  }

  const email = 'lecturer@example.com';
  let lecUser = await prisma.user.findUnique({ where: { institutionId_email: { institutionId: I, email } } });
  if (!lecUser) {
    const ids = new IdGenerationService(prisma as any, {} as any);
    await prisma.$transaction(async (tx) => {
      lecUser = await tx.user.create({ data: { institutionId: I, email, passwordHash: await bcrypt.hash('LecturerDemo123', 12), role: 'LECTURER', status: 'ACTIVE' } });
      const universityId = await ids.generate('LECTURER', I, tx);
      await tx.lecturer.create({ data: { institutionId: I, userId: lecUser.id, universityId, firstName: 'Demo', lastName: 'Lecturer', departmentId: dept.id } });
    }, { timeout: 20000 });
  }
  const lecturer = await prisma.lecturer.findFirst({ where: { userId: lecUser!.id } });
  for (const code of ['CSC101', 'CSC102']) {
    await prisma.lecturerCourseAssignment.upsert({
      where: { lecturerId_offeringId: { lecturerId: lecturer!.id, offeringId: offering[code] } }, update: { isActive: true, endedAt: null },
      create: { institutionId: I, lecturerId: lecturer!.id, offeringId: offering[code] },
    });
  }

  console.log('Sample data ready.');
  console.log(`  Session ${session.name}, "${semester.name}" is current, registration open for 60 days.`);
  console.log(`  Credit policy: min 6, max 12. Students given programme/level: ${fixed.count}.`);
  console.log('  Matric codes: CSC (Computer Science), CEG (Computer Engineering), ACC (Accounting).');
  console.log('  Demo lecturer login: lecturer@example.com / LecturerDemo123');
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
