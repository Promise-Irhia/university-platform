import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../../common/auth-user';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  CreateAssignmentDto, CreateCourseDto, CreateOfferingDto, CreatePolicyDto, CreateSemesterDto, CreateSessionDto,
  HistoryDto, StudentAcademicDto, TargetDto, UpdateCourseDto, UpdateSemesterDto,
} from './dto/academic.dto';

type Tx = Prisma.TransactionClient;
const plainTargets = (t: TargetDto[]) => t.map((x) => ({ programmeId: x.programmeId, level: x.level, category: x.category }));

@Injectable()
export class AcademicAdminService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async run<T extends { id: string }>(a: AuthUser, action: string, entityType: string, fn: (tx: Tx) => Promise<{ before?: any; after: T }>): Promise<T> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const { before, after } = await fn(tx);
        await this.audit.log({ institutionId: a.institutionId, actorUserId: a.userId, action, entityType, entityId: after.id, before, after }, tx);
        return after;
      }, { timeout: 20000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('A record with the same unique value already exists');
      throw e;
    }
  }

  private async mustExist(model: 'programme' | 'department' | 'course' | 'semester' | 'academicSession' | 'courseOffering' | 'lecturer' | 'student', id: string, institutionId: string) {
    const found = await (this.prisma as any)[model].findFirst({ where: { id, institutionId }, select: { id: true } });
    if (!found) throw new BadRequestException(`Unknown ${model}`);
  }

  async stats(institutionId: string) {
    const [students, lecturers, courses, semester] = await Promise.all([
      this.prisma.student.count({ where: { institutionId } }),
      this.prisma.lecturer.count({ where: { institutionId } }),
      this.prisma.course.count({ where: { institutionId, isActive: true } }),
      this.prisma.semester.findFirst({ where: { institutionId, isCurrent: true }, include: { session: true } }),
    ]);
    let registrations = 0, registeredStudents = 0;
    if (semester) {
      registrations = await this.prisma.courseRegistration.count({ where: { semesterId: semester.id, status: 'REGISTERED' } });
      registeredStudents = (await this.prisma.courseRegistration.groupBy({ by: ['studentId'], where: { semesterId: semester.id, status: 'REGISTERED' } })).length;
    }
    return {
      students, lecturers, courses, registrations, registeredStudents,
      currentSemester: semester ? { id: semester.id, name: semester.name, session: semester.session.name, registrationOpensAt: semester.registrationOpensAt, registrationClosesAt: semester.registrationClosesAt } : null,
    };
  }

  // Sessions & semesters
  listSessions(i: string) { return this.prisma.academicSession.findMany({ where: { institutionId: i }, orderBy: { startDate: 'desc' } }); }
  createSession(a: AuthUser, dto: CreateSessionDto) {
    if (new Date(dto.endDate) <= new Date(dto.startDate)) throw new BadRequestException('End date must be after start date');
    return this.run(a, 'session.create', 'AcademicSession', async (tx) => ({
      after: await tx.academicSession.create({ data: { institutionId: a.institutionId, name: dto.name, startDate: new Date(dto.startDate), endDate: new Date(dto.endDate) } }),
    }));
  }
  listSemesters(i: string) { return this.prisma.semester.findMany({ where: { institutionId: i }, include: { session: true }, orderBy: [{ startDate: 'desc' }] }); }
  async createSemester(a: AuthUser, dto: CreateSemesterDto) {
    await this.mustExist('academicSession', dto.sessionId, a.institutionId);
    this.checkWindow(dto.registrationOpensAt, dto.registrationClosesAt);
    return this.run(a, 'semester.create', 'Semester', async (tx) => {
      if (dto.isCurrent) await tx.semester.updateMany({ where: { institutionId: a.institutionId, isCurrent: true }, data: { isCurrent: false } });
      return {
        after: await tx.semester.create({
          data: {
            institutionId: a.institutionId, sessionId: dto.sessionId, name: dto.name, number: dto.number,
            startDate: new Date(dto.startDate), endDate: new Date(dto.endDate), isCurrent: !!dto.isCurrent,
            registrationOpensAt: dto.registrationOpensAt ? new Date(dto.registrationOpensAt) : null,
            registrationClosesAt: dto.registrationClosesAt ? new Date(dto.registrationClosesAt) : null,
          },
        }),
      };
    });
  }
  private checkWindow(o?: string, c?: string) {
    if (o && c && new Date(o) >= new Date(c)) throw new BadRequestException('Registration must close after it opens');
  }
  updateSemester(a: AuthUser, id: string, dto: UpdateSemesterDto) {
    this.checkWindow(dto.registrationOpensAt, dto.registrationClosesAt);
    return this.run(a, 'semester.update', 'Semester', async (tx) => {
      const before = await tx.semester.findFirst({ where: { id, institutionId: a.institutionId } });
      if (!before) throw new NotFoundException();
      const data: any = {};
      for (const k of ['name', 'isCurrent'] as const) if (dto[k] !== undefined) data[k] = dto[k];
      for (const k of ['startDate', 'endDate', 'registrationOpensAt', 'registrationClosesAt'] as const) if (dto[k] !== undefined) data[k] = new Date(dto[k]);
      if (dto.isCurrent) await tx.semester.updateMany({ where: { institutionId: a.institutionId, isCurrent: true, NOT: { id } }, data: { isCurrent: false } });
      return { before, after: await tx.semester.update({ where: { id }, data }) };
    });
  }

  // Courses
  listCourses(i: string) {
    return this.prisma.course.findMany({
      where: { institutionId: i }, orderBy: { code: 'asc' },
      include: { prerequisites: { include: { prerequisite: { select: { id: true, code: true } } } } },
    });
  }
  async createCourse(a: AuthUser, dto: CreateCourseDto) {
    if (dto.departmentId) await this.mustExist('department', dto.departmentId, a.institutionId);
    return this.run(a, 'course.create', 'Course', async (tx) => ({ after: await tx.course.create({ data: { ...dto, institutionId: a.institutionId } }) }));
  }
  updateCourse(a: AuthUser, id: string, dto: UpdateCourseDto) {
    return this.run(a, 'course.update', 'Course', async (tx) => {
      const before = await tx.course.findFirst({ where: { id, institutionId: a.institutionId } });
      if (!before) throw new NotFoundException();
      return { before, after: await tx.course.update({ where: { id }, data: dto }) };
    });
  }
  async setPrerequisites(a: AuthUser, courseId: string, ids: string[]) {
    await this.mustExist('course', courseId, a.institutionId);
    const unique = Array.from(new Set(ids));
    if (unique.includes(courseId)) throw new BadRequestException('A course cannot be its own prerequisite');
    const found = await this.prisma.course.count({ where: { id: { in: unique }, institutionId: a.institutionId } });
    if (found !== unique.length) throw new BadRequestException('Unknown prerequisite course');
    return this.run(a, 'course.set_prerequisites', 'Course', async (tx) => {
      const before = await tx.coursePrerequisite.findMany({ where: { courseId } });
      await tx.coursePrerequisite.deleteMany({ where: { courseId } });
      await tx.coursePrerequisite.createMany({ data: unique.map((p) => ({ courseId, prerequisiteId: p })) });
      return { before: { prerequisiteIds: before.map((b) => b.prerequisiteId) }, after: { id: courseId, prerequisiteIds: unique } };
    });
  }

  // Offerings
  listOfferings(i: string, semesterId?: string) {
    return this.prisma.courseOffering.findMany({
      where: { institutionId: i, ...(semesterId ? { semesterId } : {}) },
      include: { course: { select: { code: true, title: true, credits: true } }, semester: { select: { name: true } }, targets: { include: { programme: { select: { code: true } } } } },
      orderBy: { course: { code: 'asc' } },
    });
  }
  private async checkTargets(i: string, targets: TargetDto[]) {
    const ids = Array.from(new Set(targets.map((t) => t.programmeId)));
    const n = await this.prisma.programme.count({ where: { id: { in: ids }, institutionId: i } });
    if (n !== ids.length) throw new BadRequestException('Unknown programme in targets');
    const keys = targets.map((t) => `${t.programmeId}:${t.level}`);
    if (new Set(keys).size !== keys.length) throw new BadRequestException('Duplicate programme/level in targets');
  }
  async createOffering(a: AuthUser, dto: CreateOfferingDto) {
    await this.mustExist('course', dto.courseId, a.institutionId);
    await this.mustExist('semester', dto.semesterId, a.institutionId);
    await this.checkTargets(a.institutionId, dto.targets);
    return this.run(a, 'offering.create', 'CourseOffering', async (tx) => ({
      after: await tx.courseOffering.create({
        data: { institutionId: a.institutionId, courseId: dto.courseId, semesterId: dto.semesterId, targets: { create: plainTargets(dto.targets) } },
        include: { targets: true },
      }),
    }));
  }
  async setTargets(a: AuthUser, id: string, targets: TargetDto[]) {
    await this.mustExist('courseOffering', id, a.institutionId);
    await this.checkTargets(a.institutionId, targets);
    return this.run(a, 'offering.set_targets', 'CourseOffering', async (tx) => {
      const before = await tx.offeringTarget.findMany({ where: { offeringId: id } });
      await tx.offeringTarget.deleteMany({ where: { offeringId: id } });
      await tx.offeringTarget.createMany({ data: plainTargets(targets).map((t) => ({ ...t, offeringId: id })) });
      return { before, after: { id, targets } };
    });
  }
  setOpen(a: AuthUser, id: string, isOpen: boolean) {
    return this.run(a, 'offering.set_open', 'CourseOffering', async (tx) => {
      const before = await tx.courseOffering.findFirst({ where: { id, institutionId: a.institutionId } });
      if (!before) throw new NotFoundException();
      return { before, after: await tx.courseOffering.update({ where: { id }, data: { isOpen } }) };
    });
  }

  // Credit policies
  listPolicies(i: string) { return this.prisma.creditLoadPolicy.findMany({ where: { institutionId: i }, orderBy: { createdAt: 'desc' } }); }
  async createPolicy(a: AuthUser, dto: CreatePolicyDto) {
    if (dto.minCredits > dto.maxCredits) throw new BadRequestException('Minimum credits cannot exceed maximum');
    if (dto.semesterId) await this.mustExist('semester', dto.semesterId, a.institutionId);
    if (dto.programmeId) await this.mustExist('programme', dto.programmeId, a.institutionId);
    if (dto.departmentId) await this.mustExist('department', dto.departmentId, a.institutionId);
    return this.run(a, 'credit_policy.create', 'CreditLoadPolicy', async (tx) => ({
      after: await tx.creditLoadPolicy.create({ data: { ...dto, institutionId: a.institutionId, createdById: a.userId } }),
    }));
  }
  setPolicyActive(a: AuthUser, id: string, isActive: boolean) {
    return this.run(a, 'credit_policy.set_active', 'CreditLoadPolicy', async (tx) => {
      const before = await tx.creditLoadPolicy.findFirst({ where: { id, institutionId: a.institutionId } });
      if (!before) throw new NotFoundException();
      return { before, after: await tx.creditLoadPolicy.update({ where: { id }, data: { isActive } }) };
    });
  }

  // Lecturer assignments
  listAssignments(i: string) {
    return this.prisma.lecturerCourseAssignment.findMany({
      where: { institutionId: i, isActive: true },
      include: { lecturer: { select: { firstName: true, lastName: true, universityId: true } }, offering: { include: { course: { select: { code: true, title: true } }, semester: { select: { name: true } } } } },
    });
  }
  async createAssignment(a: AuthUser, dto: CreateAssignmentDto) {
    await this.mustExist('lecturer', dto.lecturerId, a.institutionId);
    await this.mustExist('courseOffering', dto.offeringId, a.institutionId);
    return this.run(a, 'assignment.create', 'LecturerCourseAssignment', async (tx) => {
      const existing = await tx.lecturerCourseAssignment.findUnique({ where: { lecturerId_offeringId: { lecturerId: dto.lecturerId, offeringId: dto.offeringId } } });
      if (existing) return { before: existing, after: await tx.lecturerCourseAssignment.update({ where: { id: existing.id }, data: { isActive: true, endedAt: null, assignedById: a.userId } }) };
      return { after: await tx.lecturerCourseAssignment.create({ data: { institutionId: a.institutionId, lecturerId: dto.lecturerId, offeringId: dto.offeringId, assignedById: a.userId } }) };
    });
  }
  endAssignment(a: AuthUser, id: string) {
    return this.run(a, 'assignment.end', 'LecturerCourseAssignment', async (tx) => {
      const before = await tx.lecturerCourseAssignment.findFirst({ where: { id, institutionId: a.institutionId } });
      if (!before) throw new NotFoundException();
      return { before, after: await tx.lecturerCourseAssignment.update({ where: { id }, data: { isActive: false, endedAt: new Date() } }) };
    });
  }

  // Student academic record
  async updateStudentAcademic(a: AuthUser, studentId: string, dto: StudentAcademicDto) {
    if (dto.programmeId) await this.mustExist('programme', dto.programmeId, a.institutionId);
    return this.run(a, 'student.academic_update', 'Student', async (tx) => {
      const before = await tx.student.findFirst({ where: { id: studentId, institutionId: a.institutionId } });
      if (!before) throw new NotFoundException();
      return { before, after: await tx.student.update({ where: { id: studentId }, data: dto }) };
    });
  }
  async addHistory(a: AuthUser, studentId: string, dto: HistoryDto) {
    await this.mustExist('student', studentId, a.institutionId);
    await this.mustExist('course', dto.courseId, a.institutionId);
    return this.run(a, 'student.history_add', 'StudentCourseHistory', async (tx) => ({
      after: await tx.studentCourseHistory.create({ data: { ...dto, institutionId: a.institutionId, studentId, recordedById: a.userId } }),
    }));
  }
}
