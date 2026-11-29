import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CourseCategory, CourseOutcome, Prisma, Semester, Student } from '@prisma/client';
import { AuthUser } from '../../common/auth-user';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateOverrideDto } from './dto/academic.dto';

const PASSED_OUTCOMES: CourseOutcome[] = ['PASSED', 'EXEMPTED', 'TRANSFERRED'];
const CATEGORY_ORDER: Record<string, number> = { COMPULSORY: 0, ELECTIVE: 1, OPTIONAL: 2 };

interface Eligible { offering: any; course: any; category: CourseCategory; isCarryover: boolean; missing: string[] }

@Injectable()
export class RegistrationService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private async studentByUser(userId: string): Promise<Student> {
    const s = await this.prisma.student.findUnique({ where: { userId } });
    if (!s) throw new ForbiddenException('Student profile not found');
    return s;
  }

  private currentSemester(institutionId: string) {
    return this.prisma.semester.findFirst({ where: { institutionId, isCurrent: true }, include: { session: true } });
  }

  private async outcomes(studentId: string) {
    const rows = await this.prisma.studentCourseHistory.findMany({ where: { studentId }, orderBy: { createdAt: 'asc' } });
    const latest = new Map<string, CourseOutcome>();
    for (const r of rows) latest.set(r.courseId, r.outcome);
    const passed = new Set<string>();
    const failed = new Set<string>();
    latest.forEach((o, courseId) => {
      if (PASSED_OUTCOMES.includes(o)) passed.add(courseId);
      else if (o === 'FAILED') failed.add(courseId);
    });
    return { passed, failed };
  }

  /** Offerings this student may register this semester: level courses + failed (carryover) courses. */
  private async eligibility(student: Student, semester: Semester): Promise<Map<string, Eligible>> {
    const { passed, failed } = await this.outcomes(student.id);
    const offerings = await this.prisma.courseOffering.findMany({
      where: {
        semesterId: semester.id, isOpen: true,
        OR: [
          { targets: { some: { programmeId: student.programmeId, level: student.currentLevel } } },
          { courseId: { in: Array.from(failed) } },
        ],
      },
      include: {
        course: { include: { prerequisites: { include: { prerequisite: { select: { code: true } } } } } },
        targets: { where: { programmeId: student.programmeId, level: student.currentLevel } },
      },
    });
    const map = new Map<string, Eligible>();
    for (const o of offerings) {
      if (!o.course.isActive || passed.has(o.courseId)) continue;
      map.set(o.id, {
        offering: o, course: o.course,
        category: o.targets[0]?.category ?? 'COMPULSORY',
        isCarryover: failed.has(o.courseId),
        missing: o.course.prerequisites.filter((p) => !passed.has(p.prerequisiteId)).map((p) => p.prerequisite.code),
      });
    }
    return map;
  }

  /** Most specific active policy wins (programme/department/level/semester each add specificity). */
  private async resolvePolicy(student: Student, semester: Semester) {
    const programme = student.programmeId
      ? await this.prisma.programme.findUnique({ where: { id: student.programmeId }, select: { departmentId: true } })
      : null;
    const candidates = await this.prisma.creditLoadPolicy.findMany({
      where: {
        institutionId: student.institutionId, isActive: true,
        AND: [
          { OR: [{ semesterId: null }, { semesterId: semester.id }] },
          { OR: [{ programmeId: null }, { programmeId: student.programmeId }] },
          { OR: [{ departmentId: null }, { departmentId: programme?.departmentId ?? undefined }] },
          { OR: [{ level: null }, { level: student.currentLevel }] },
        ],
      },
    });
    const score = (p: any) => [p.semesterId, p.programmeId, p.departmentId, p.level].filter((x) => x !== null).length;
    candidates.sort((a, b) => score(b) - score(a) || b.createdAt.getTime() - a.createdAt.getTime());
    return candidates[0] ?? null;
  }

  private findOverride(studentId: string, semesterId: string) {
    return this.prisma.creditLoadOverride.findFirst({
      where: { studentId, semesterId, isActive: true, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      orderBy: { createdAt: 'desc' },
    });
  }

  async summary(student: Student) {
    const semester = await this.currentSemester(student.institutionId);
    if (!semester) return { ready: false, message: 'No current semester has been configured by the university yet.' };
    const now = new Date();
    const { registrationOpensAt: opensAt, registrationClosesAt: closesAt } = semester;
    const window = { opensAt, closesAt, open: !!(opensAt && closesAt && now >= opensAt && now <= closesAt) };
    const base = { semester: { id: semester.id, name: semester.name, session: semester.session.name }, window };
    if (student.status !== 'ACTIVE') return { ...base, ready: false, message: 'Your academic status does not currently allow course registration.' };
    if (!student.programmeId || !student.currentLevel) {
      return { ...base, ready: false, message: 'Your programme and level have not been set yet. Please contact the administrator.' };
    }
    const [policy, override, regs, elig] = await Promise.all([
      this.resolvePolicy(student, semester),
      this.findOverride(student.id, semester.id),
      this.prisma.courseRegistration.findMany({ where: { studentId: student.id, semesterId: semester.id, status: 'REGISTERED' }, include: { course: true } }),
      this.eligibility(student, semester),
    ]);
    const regSet = new Set(regs.map((r) => r.offeringId));
    const courses = Array.from(elig.values())
      .map((e) => ({
        offeringId: e.offering.id, courseId: e.course.id, code: e.course.code, title: e.course.title,
        credits: e.course.credits, category: e.category, isCarryover: e.isCarryover,
        missingPrerequisites: e.missing, registered: regSet.has(e.offering.id),
      }))
      .sort((a, b) => CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category] || a.code.localeCompare(b.code));
    return {
      ...base, ready: true,
      policy: policy ? { minCredits: policy.minCredits, maxCredits: policy.maxCredits } : null,
      override: override ? { maxCredits: override.maxCredits, expiresAt: override.expiresAt, reason: override.reason } : null,
      effectiveMaxCredits: override?.maxCredits ?? policy?.maxCredits ?? null,
      registeredCredits: regs.reduce((n, r) => n + r.credits, 0),
      registered: regs.map((r) => ({ offeringId: r.offeringId, code: r.course.code, title: r.course.title, credits: r.credits, category: r.category, isCarryover: r.isCarryover })),
      courses,
    };
  }

  async optionsFor(userId: string) {
    return this.summary(await this.studentByUser(userId));
  }

  async submit(userId: string, offeringIds: string[], ip?: string) {
    const student = await this.studentByUser(userId);
    const semester = await this.currentSemester(student.institutionId);
    if (!semester) throw new BadRequestException('No current semester has been configured.');
    const now = new Date();
    if (!semester.registrationOpensAt || !semester.registrationClosesAt || now < semester.registrationOpensAt || now > semester.registrationClosesAt) {
      throw new BadRequestException('Course registration is not open at the moment.');
    }
    if (student.status !== 'ACTIVE') throw new ForbiddenException('Your academic status does not allow registration.');
    if (!student.programmeId || !student.currentLevel) throw new BadRequestException('Your programme and level have not been set.');

    const ids = Array.from(new Set(offeringIds));
    const elig = await this.eligibility(student, semester);
    let total = 0;
    for (const id of ids) {
      const e = elig.get(id);
      if (!e) throw new BadRequestException('One or more selected courses are not available to you.');
      if (e.missing.length) throw new BadRequestException(`${e.course.code} requires: ${e.missing.join(', ')}`);
      total += e.course.credits;
    }
    const policy = await this.resolvePolicy(student, semester);
    if (!policy) throw new BadRequestException('No credit load policy has been configured. Please contact the administrator.');
    const override = await this.findOverride(student.id, semester.id);
    const max = override?.maxCredits ?? policy.maxCredits;
    if (total > max) throw new BadRequestException(`You selected ${total} credits but your limit is ${max}. Remove a course, or ask the administrator for an approved exception.`);
    if (total < policy.minCredits) throw new BadRequestException(`You selected ${total} credits but the minimum is ${policy.minCredits}.`);

    await this.prisma.$transaction(async (tx) => {
      // Serialize concurrent submissions for the same student.
      await tx.$executeRaw`SELECT id FROM "Student" WHERE id = ${student.id}::uuid FOR UPDATE`;
      const existing = await tx.courseRegistration.findMany({ where: { studentId: student.id, semesterId: semester.id } });
      const before = existing.filter((r) => r.status === 'REGISTERED').map((r) => r.offeringId);
      for (const id of ids) {
        const e = elig.get(id)!;
        const data = { credits: e.course.credits, category: e.category, isCarryover: e.isCarryover, status: 'REGISTERED' as const, droppedAt: null };
        const prev = existing.find((r) => r.offeringId === id);
        if (prev) await tx.courseRegistration.update({ where: { id: prev.id }, data });
        else await tx.courseRegistration.create({ data: { ...data, institutionId: student.institutionId, studentId: student.id, offeringId: id, semesterId: semester.id, courseId: e.course.id } });
      }
      for (const r of existing) {
        if (r.status === 'REGISTERED' && !ids.includes(r.offeringId)) {
          await tx.courseRegistration.update({ where: { id: r.id }, data: { status: 'DROPPED', droppedAt: new Date() } });
        }
      }
      await this.audit.log({
        institutionId: student.institutionId, actorUserId: userId, action: 'registration.submit', entityType: 'Student', entityId: student.id,
        before: { offeringIds: before }, after: { offeringIds: ids, totalCredits: total, maxCredits: max, overrideApplied: !!override }, ipAddress: ip,
      }, tx);
    }, { timeout: 20000 });
    return this.summary(student);
  }

  async historyFor(userId: string) {
    const student = await this.studentByUser(userId);
    const rows = await this.prisma.courseRegistration.findMany({
      where: { studentId: student.id }, include: { course: true, semester: { include: { session: true } } }, orderBy: { createdAt: 'desc' },
    });
    return rows.map((r) => ({
      id: r.id, code: r.course.code, title: r.course.title, credits: r.credits, category: r.category,
      isCarryover: r.isCarryover, status: r.status, semester: r.semester.name, session: r.semester.session.name,
    }));
  }

  // ───────── admin ─────────
  async lookup(institutionId: string, q: string) {
    const term = (q || '').trim();
    if (!term) throw new BadRequestException('Enter a matriculation number or university ID');
    const student = await this.prisma.student.findFirst({
      where: { institutionId, OR: [{ matricNumber: { equals: term, mode: 'insensitive' } }, { universityId: { equals: term, mode: 'insensitive' } }] },
      include: { programme: true },
    });
    if (!student) throw new NotFoundException('No student found with that ID');
    return {
      student: { id: student.id, universityId: student.universityId, matricNumber: student.matricNumber, name: `${student.firstName} ${student.lastName}`, programme: student.programme?.name ?? null, level: student.currentLevel, status: student.status },
      registration: await this.summary(student),
    };
  }

  async createOverride(actor: AuthUser, dto: CreateOverrideDto, ip?: string) {
    const [student, semester] = await Promise.all([
      this.prisma.student.findFirst({ where: { id: dto.studentId, institutionId: actor.institutionId } }),
      this.prisma.semester.findFirst({ where: { id: dto.semesterId, institutionId: actor.institutionId } }),
    ]);
    if (!student || !semester) throw new NotFoundException('Student or semester not found');
    return this.prisma.$transaction(async (tx) => {
      // Older overrides for this student+semester are deactivated, never deleted.
      await tx.creditLoadOverride.updateMany({ where: { studentId: student.id, semesterId: semester.id, isActive: true }, data: { isActive: false } });
      const created = await tx.creditLoadOverride.create({
        data: {
          institutionId: actor.institutionId, studentId: student.id, semesterId: semester.id, maxCredits: dto.maxCredits,
          reason: dto.reason, createdById: actor.userId,
          expiresAt: dto.validDays ? new Date(Date.now() + dto.validDays * 86400000) : null,
        },
      });
      await this.audit.log({
        institutionId: actor.institutionId, actorUserId: actor.userId, action: 'credit_override.create', entityType: 'CreditLoadOverride',
        entityId: created.id, after: created, reason: dto.reason, ipAddress: ip,
      }, tx);
      return created;
    }, { timeout: 15000 });
  }
}
