import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateAssignmentDto, GradeDto, SubmitDto, UpdateAssignmentDto } from './assignments.dto';
import { FilesService, UploadedFileLike } from './files.service';
import { submissionTiming } from './upload.util';

const MAX_ATTACHMENTS = 5;
const statusOf = (s?: { marks: number | null; released?: boolean } | null, late?: boolean) =>
  !s ? 'NOT_SUBMITTED' : s.marks !== null && s.released ? 'GRADED' : late ? 'LATE' : 'SUBMITTED';

@Injectable()
export class AssignmentsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private files: FilesService) {}

  // ───────── helpers ─────────
  private async lecturerOf(userId: string) {
    const l = await this.prisma.lecturer.findUnique({ where: { userId } });
    if (!l) throw new ForbiddenException('Lecturer profile not found');
    return l;
  }
  private async studentOf(userId: string) {
    const s = await this.prisma.student.findUnique({ where: { userId } });
    if (!s) throw new ForbiddenException('Student profile not found');
    return s;
  }
  private async assertTeaches(lecturerId: string, offeringId: string) {
    const a = await this.prisma.lecturerCourseAssignment.findFirst({ where: { lecturerId, offeringId, isActive: true } });
    if (!a) throw new ForbiddenException('You are not assigned to this course.');
  }
  private async manage(userId: string, assignmentId: string) {
    const lecturer = await this.lecturerOf(userId);
    const a = await this.prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { offering: { include: { course: true } }, attachments: { include: { file: true } } },
    });
    if (!a || a.institutionId !== lecturer.institutionId) throw new NotFoundException('Assignment not found');
    await this.assertTeaches(lecturer.id, a.offeringId);
    return { lecturer, a };
  }
  private fileInfo(baseUrl: string, f: { id: string; originalName: string; sizeBytes: number }) {
    return { id: f.id, name: f.originalName, size: f.sizeBytes, url: this.files.link(baseUrl, f) };
  }

  // ───────── lecturer ─────────
  async create(userId: string, dto: CreateAssignmentDto, ip?: string) {
    const lecturer = await this.lecturerOf(userId);
    await this.assertTeaches(lecturer.id, dto.offeringId);
    const deadline = new Date(dto.deadline);
    if (deadline <= new Date()) throw new BadRequestException('The deadline must be in the future.');
    const lateUntil = dto.allowLate && dto.lateUntil ? new Date(dto.lateUntil) : null;
    if (dto.allowLate && (!lateUntil || lateUntil <= deadline)) throw new BadRequestException('The late submission cut-off must be after the deadline.');
    const offering = await this.prisma.courseOffering.findUnique({ where: { id: dto.offeringId }, include: { course: true } });
    return this.prisma.$transaction(async (tx) => {
      const a = await tx.assignment.create({
        data: {
          institutionId: lecturer.institutionId, offeringId: dto.offeringId, lecturerId: lecturer.id, title: dto.title.trim(), instructions: dto.instructions.trim(),
          maxMarks: dto.maxMarks, deadline, allowLate: dto.allowLate, lateUntil, allowResubmission: dto.allowResubmission,
          status: dto.publish ? 'PUBLISHED' : 'DRAFT', publishedAt: dto.publish ? new Date() : null,
        },
      });
      await this.audit.log({ institutionId: a.institutionId, actorUserId: userId, action: dto.publish ? 'assignment.create_publish' : 'assignment.create', entityType: 'Assignment', entityId: a.id, after: { course: offering.course.code, title: a.title, deadline, maxMarks: a.maxMarks }, ipAddress: ip }, tx);
      return { id: a.id };
    }, { timeout: 20000 });
  }

  async update(userId: string, id: string, dto: UpdateAssignmentDto, ip?: string) {
    const { a } = await this.manage(userId, id);
    const data: Prisma.AssignmentUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title.trim();
    if (dto.instructions !== undefined) data.instructions = dto.instructions.trim();
    if (dto.allowResubmission !== undefined) data.allowResubmission = dto.allowResubmission;
    if (dto.maxMarks !== undefined) {
      const top = await this.prisma.submission.aggregate({ where: { assignmentId: id }, _max: { marks: true } });
      if (top._max.marks !== null && dto.maxMarks < top._max.marks) throw new BadRequestException(`Some work already has ${top._max.marks} marks, so the maximum cannot be lower than that.`);
      data.maxMarks = dto.maxMarks;
    }
    let deadline = a.deadline, lateUntil = a.lateUntil;
    if (dto.deadline !== undefined) {
      const nd = new Date(dto.deadline);
      if (lateUntil && dto.lateUntil === undefined && lateUntil <= nd) lateUntil = new Date(lateUntil.getTime() + (nd.getTime() - deadline.getTime())); // keep the late window with the deadline
      deadline = nd;
    }
    if (dto.lateUntil !== undefined) lateUntil = new Date(dto.lateUntil);
    const allowLate = dto.allowLate ?? a.allowLate;
    if (allowLate && (!lateUntil || lateUntil <= deadline)) throw new BadRequestException('The late submission cut-off must be after the deadline.');
    data.deadline = deadline; data.allowLate = allowLate; data.lateUntil = allowLate ? lateUntil : null;
    await this.prisma.$transaction(async (tx) => {
      const after = await tx.assignment.update({ where: { id }, data });
      await this.audit.log({ institutionId: a.institutionId, actorUserId: userId, action: 'assignment.update', entityType: 'Assignment', entityId: id, before: { title: a.title, deadline: a.deadline, maxMarks: a.maxMarks, allowLate: a.allowLate, lateUntil: a.lateUntil }, after: { title: after.title, deadline: after.deadline, maxMarks: after.maxMarks, allowLate: after.allowLate, lateUntil: after.lateUntil }, ipAddress: ip }, tx);
    });
    return { ok: true };
  }

  private async setStatus(userId: string, id: string, status: 'PUBLISHED' | 'ARCHIVED', ip?: string) {
    const { a } = await this.manage(userId, id);
    await this.prisma.$transaction(async (tx) => {
      await tx.assignment.update({ where: { id }, data: { status, ...(status === 'PUBLISHED' && !a.publishedAt ? { publishedAt: new Date() } : {}) } });
      await this.audit.log({ institutionId: a.institutionId, actorUserId: userId, action: status === 'PUBLISHED' ? 'assignment.publish' : 'assignment.archive', entityType: 'Assignment', entityId: id, before: { status: a.status }, after: { status }, ipAddress: ip }, tx);
    });
    return { ok: true };
  }
  publish(userId: string, id: string, ip?: string) { return this.setStatus(userId, id, 'PUBLISHED', ip); }
  archive(userId: string, id: string, ip?: string) { return this.setStatus(userId, id, 'ARCHIVED', ip); }

  async attach(userId: string, id: string, file: UploadedFileLike | undefined, baseUrl: string, ip?: string) {
    const { a } = await this.manage(userId, id);
    if (a.attachments.length >= MAX_ATTACHMENTS) throw new BadRequestException(`An assignment can have at most ${MAX_ATTACHMENTS} attachments.`);
    const stored = await this.files.save(a.institutionId, userId, `assignments/${id}`, file);
    await this.prisma.$transaction(async (tx) => {
      await tx.assignmentAttachment.create({ data: { assignmentId: id, fileId: stored.id } });
      await this.audit.log({ institutionId: a.institutionId, actorUserId: userId, action: 'assignment.attach_file', entityType: 'Assignment', entityId: id, after: { file: stored.originalName, sha256: stored.sha256 }, ipAddress: ip }, tx);
    });
    return this.fileInfo(baseUrl, stored);
  }

  async listMine(userId: string) {
    const lecturer = await this.lecturerOf(userId);
    const offerings = (await this.prisma.lecturerCourseAssignment.findMany({ where: { lecturerId: lecturer.id, isActive: true }, select: { offeringId: true } })).map((o) => o.offeringId);
    const rows = await this.prisma.assignment.findMany({
      where: { offeringId: { in: offerings }, status: { not: 'ARCHIVED' } }, orderBy: { deadline: 'desc' },
      include: { offering: { include: { course: true } } },
    });
    const ids = rows.map((r) => r.id);
    const [subs, regs] = await Promise.all([
      this.prisma.submission.findMany({ where: { assignmentId: { in: ids } }, select: { assignmentId: true, marks: true } }),
      this.prisma.courseRegistration.groupBy({ by: ['offeringId'], where: { offeringId: { in: offerings }, status: 'REGISTERED' }, _count: { _all: true } }),
    ]);
    return rows.map((r) => {
      const mine = subs.filter((s) => s.assignmentId === r.id);
      return {
        id: r.id, title: r.title, courseCode: r.offering.course.code, deadline: r.deadline, maxMarks: r.maxMarks, status: r.status,
        submitted: mine.length, graded: mine.filter((s) => s.marks !== null).length,
        registered: regs.find((g) => g.offeringId === r.offeringId)?._count._all ?? 0,
      };
    });
  }

  async lecturerDetail(userId: string, id: string, baseUrl: string) {
    const { a } = await this.manage(userId, id);
    const [regs, subs] = await Promise.all([
      this.prisma.courseRegistration.findMany({ where: { offeringId: a.offeringId, status: 'REGISTERED' }, select: { studentId: true } }),
      this.prisma.submission.findMany({ where: { assignmentId: id }, include: { versions: { orderBy: { versionNo: 'desc' }, take: 1 } } }),
    ]);
    const ids = Array.from(new Set([...regs.map((r) => r.studentId), ...subs.map((s) => s.studentId)]));
    const students = await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, universityId: true, matricNumber: true } });
    const roster = students.map((st) => {
      const s = subs.find((x) => x.studentId === st.id);
      const v = s?.versions[0];
      return {
        studentId: st.id, name: `${st.lastName} ${st.firstName}`, universityId: st.universityId, matricNumber: st.matricNumber,
        submissionId: s?.id ?? null, status: s ? (s.marks !== null ? 'GRADED' : v?.isLate ? 'LATE' : 'SUBMITTED') : 'NOT_SUBMITTED',
        marks: s?.marks ?? null, released: s?.released ?? false, submittedAt: v?.submittedAt ?? null, version: s?.latestVersion ?? 0,
      };
    }).sort((x, y) => x.name.localeCompare(y.name));
    return {
      id: a.id, title: a.title, instructions: a.instructions, courseCode: a.offering.course.code, courseTitle: a.offering.course.title,
      maxMarks: a.maxMarks, deadline: a.deadline, allowLate: a.allowLate, lateUntil: a.lateUntil, allowResubmission: a.allowResubmission, status: a.status,
      attachments: a.attachments.map((x) => this.fileInfo(baseUrl, x.file)),
      counts: { registered: regs.length, submitted: subs.length, graded: subs.filter((s) => s.marks !== null).length, released: subs.filter((s) => s.released).length },
      roster,
    };
  }

  private async mySubmission(userId: string, submissionId: string) {
    const lecturer = await this.lecturerOf(userId);
    const sub = await this.prisma.submission.findUnique({
      where: { id: submissionId },
      include: { assignment: { include: { offering: { include: { course: true } } } }, versions: { orderBy: { versionNo: 'desc' }, include: { file: true } }, student: true },
    });
    if (!sub || sub.institutionId !== lecturer.institutionId) throw new NotFoundException('Submission not found');
    await this.assertTeaches(lecturer.id, sub.assignment.offeringId);
    return { lecturer, sub };
  }

  async submissionDetail(userId: string, submissionId: string, baseUrl: string) {
    const { sub } = await this.mySubmission(userId, submissionId);
    return {
      id: sub.id, assignmentId: sub.assignmentId, title: sub.assignment.title, courseCode: sub.assignment.offering.course.code, maxMarks: sub.assignment.maxMarks,
      student: { name: `${sub.student.lastName} ${sub.student.firstName}`, universityId: sub.student.universityId, matricNumber: sub.student.matricNumber },
      marks: sub.marks, feedback: sub.feedback, released: sub.released,
      versions: sub.versions.map((v) => ({ versionNo: v.versionNo, submittedAt: v.submittedAt, isLate: v.isLate, note: v.note, file: this.fileInfo(baseUrl, v.file) })),
    };
  }

  async grade(userId: string, submissionId: string, dto: GradeDto, ip?: string) {
    const { lecturer, sub } = await this.mySubmission(userId, submissionId);
    if (dto.marks > sub.assignment.maxMarks) throw new BadRequestException(`Marks cannot be more than ${sub.assignment.maxMarks}.`);
    const release = dto.release ?? sub.released;
    await this.prisma.$transaction(async (tx) => {
      await tx.submission.update({
        where: { id: sub.id },
        data: { marks: dto.marks, feedback: dto.feedback?.trim() || null, gradedAt: new Date(), gradedById: lecturer.id, released: release, releasedAt: release ? (sub.releasedAt ?? new Date()) : null },
      });
      await this.audit.log({ institutionId: sub.institutionId, actorUserId: userId, action: 'submission.grade', entityType: 'Submission', entityId: sub.id, before: { marks: sub.marks, released: sub.released }, after: { marks: dto.marks, released: release }, ipAddress: ip }, tx);
    });
    return { ok: true };
  }

  async releaseAll(userId: string, id: string, ip?: string) {
    const { a } = await this.manage(userId, id);
    const r = await this.prisma.$transaction(async (tx) => {
      const u = await tx.submission.updateMany({ where: { assignmentId: id, marks: { not: null }, released: false }, data: { released: true, releasedAt: new Date() } });
      await this.audit.log({ institutionId: a.institutionId, actorUserId: userId, action: 'assignment.release_marks', entityType: 'Assignment', entityId: id, after: { released: u.count }, ipAddress: ip }, tx);
      return u;
    });
    return { released: r.count };
  }

  // ───────── student ─────────
  private async registeredOfferings(studentId: string) {
    return (await this.prisma.courseRegistration.findMany({ where: { studentId, status: 'REGISTERED' }, select: { offeringId: true } })).map((r) => r.offeringId);
  }

  async studentList(userId: string) {
    const student = await this.studentOf(userId);
    const offerings = await this.registeredOfferings(student.id);
    const rows = await this.prisma.assignment.findMany({
      where: { offeringId: { in: offerings }, status: 'PUBLISHED' }, orderBy: { deadline: 'asc' },
      include: { offering: { include: { course: true } }, submissions: { where: { studentId: student.id }, include: { versions: { orderBy: { versionNo: 'desc' }, take: 1 } } } },
    });
    const now = new Date();
    return rows.map((a) => {
      const s = a.submissions[0];
      const t = submissionTiming(now.getTime(), a.deadline.getTime(), a.allowLate, a.lateUntil?.getTime() ?? null);
      return {
        id: a.id, title: a.title, courseCode: a.offering.course.code, deadline: a.deadline, maxMarks: a.maxMarks,
        status: statusOf(s, s?.versions[0]?.isLate), marks: s?.released ? s.marks : null, open: t.ok,
      };
    });
  }

  private async studentAssignment(student: { id: string; institutionId: string }, id: string) {
    const a = await this.prisma.assignment.findFirst({
      where: { id, institutionId: student.institutionId, status: 'PUBLISHED' },
      include: { offering: { include: { course: true } }, attachments: { include: { file: true } } },
    });
    if (!a) throw new NotFoundException('Assignment not found');
    const reg = await this.prisma.courseRegistration.findFirst({ where: { studentId: student.id, offeringId: a.offeringId, status: 'REGISTERED' } });
    if (!reg) throw new ForbiddenException('You are not registered for this course.');
    return a;
  }

  async studentDetail(userId: string, id: string, baseUrl: string) {
    const student = await this.studentOf(userId);
    const a = await this.studentAssignment(student, id);
    const sub = await this.prisma.submission.findUnique({
      where: { assignmentId_studentId: { assignmentId: id, studentId: student.id } },
      include: { versions: { orderBy: { versionNo: 'desc' }, include: { file: true } } },
    });
    const t = submissionTiming(Date.now(), a.deadline.getTime(), a.allowLate, a.lateUntil?.getTime() ?? null);
    let canSubmit = t.ok, reason = t.reason;
    if (canSubmit && sub) {
      if (!a.allowResubmission) { canSubmit = false; reason = 'You have already submitted this assignment.'; }
      else if (sub.marks !== null) { canSubmit = false; reason = 'This work has already been marked.'; }
    }
    return {
      id: a.id, title: a.title, instructions: a.instructions, courseCode: a.offering.course.code, courseTitle: a.offering.course.title,
      maxMarks: a.maxMarks, deadline: a.deadline, allowLate: a.allowLate, lateUntil: a.lateUntil, allowResubmission: a.allowResubmission,
      attachments: a.attachments.map((x) => this.fileInfo(baseUrl, x.file)),
      status: statusOf(sub, sub?.versions[0]?.isLate), canSubmit, cannotSubmitReason: canSubmit ? '' : reason, willBeLate: canSubmit && t.late,
      submission: sub && {
        versions: sub.versions.map((v) => ({ versionNo: v.versionNo, submittedAt: v.submittedAt, isLate: v.isLate, note: v.note, file: this.fileInfo(baseUrl, v.file) })),
        marks: sub.released ? sub.marks : null, feedback: sub.released ? sub.feedback : null, graded: sub.released && sub.marks !== null,
      },
    };
  }

  async submit(userId: string, id: string, dto: SubmitDto, file: UploadedFileLike | undefined, ip?: string) {
    const student = await this.studentOf(userId);
    const a = await this.studentAssignment(student, id);
    const existing = await this.prisma.submission.findUnique({ where: { assignmentId_studentId: { assignmentId: id, studentId: student.id } } });
    const t = submissionTiming(Date.now(), a.deadline.getTime(), a.allowLate, a.lateUntil?.getTime() ?? null);
    if (!t.ok) throw new BadRequestException(t.reason);
    if (existing) {
      if (!a.allowResubmission) throw new BadRequestException('You have already submitted this assignment.');
      if (existing.marks !== null) throw new BadRequestException('This work has already been marked, so it cannot be replaced.');
    }
    const stored = await this.files.save(student.institutionId, userId, `submissions/${id}`, file);
    const now = new Date(); // the only timestamp that counts
    try {
      return await this.prisma.$transaction(async (tx) => {
        let versionNo = 1;
        let subId = existing?.id;
        if (existing) { versionNo = existing.latestVersion + 1; await tx.submission.update({ where: { id: existing.id }, data: { latestVersion: versionNo } }); }
        else subId = (await tx.submission.create({ data: { institutionId: student.institutionId, assignmentId: id, studentId: student.id } })).id;
        const v = await tx.submissionVersion.create({ data: { submissionId: subId!, versionNo, fileId: stored.id, note: dto.note?.trim() || null, submittedAt: now, isLate: t.late } });
        await this.audit.log({ institutionId: student.institutionId, actorUserId: userId, action: 'submission.create', entityType: 'Submission', entityId: subId, after: { assignmentId: id, version: versionNo, late: t.late, file: stored.originalName, sha256: stored.sha256 }, ipAddress: ip }, tx);
        return { message: 'Submission received.', submittedAt: v.submittedAt, isLate: v.isLate, version: versionNo, fileName: stored.originalName };
      }, { timeout: 20000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Your submission was just recorded. Refresh to check.');
      throw e;
    }
  }
}
