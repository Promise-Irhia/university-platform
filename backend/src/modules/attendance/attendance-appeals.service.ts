import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AttendanceService } from './attendance.service';
import { appealProblem, clampDays, withinWindow } from './appeal.util';
import { DecideAppealDto, SubmitAppealDto } from './attendance-appeals.dto';

/** A student asks for a mark to be looked at again. The lecturer has the final say. */
@Injectable()
export class AppealsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotificationsService, private attendance: AttendanceService) {}

  private async windowDays(institutionId: string) {
    const i = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { settings: true } });
    return clampDays((i?.settings as any)?.attendancePolicy?.appealWindowDays);
  }
  private async studentOf(userId: string) {
    const s = await this.prisma.student.findUnique({ where: { userId } });
    if (!s) throw new ForbiddenException('Student profile not found');
    return s;
  }
  private async lecturerOf(userId: string) {
    const l = await this.prisma.lecturer.findUnique({ where: { userId } });
    if (!l) throw new ForbiddenException('Lecturer profile not found');
    return l;
  }
  private tell(institutionId: string, userId: string, title: string, body: string) {
    return this.notify.notifyUsers(institutionId, [userId], { type: 'ATTENDANCE', title, body }).catch(() => undefined);
  }

  // ───────── student ─────────
  async submit(userId: string, recordId: string, dto: SubmitAppealDto, ip?: string) {
    const st = await this.studentOf(userId);
    const rec = await this.prisma.attendanceRecord.findFirst({ where: { id: recordId, studentId: st.id }, include: { session: { include: { lecturer: true } } } });
    if (!rec) throw new NotFoundException('Attendance record not found');
    if (rec.session.status !== 'CLOSED') throw new BadRequestException('You can appeal once the lecturer has closed the class.');
    const days = await this.windowDays(st.institutionId);
    if (!withinWindow(rec.session.startsAt, new Date(), days)) throw new BadRequestException(`Appeals must be made within ${days} day(s) of the class.`);
    const problem = appealProblem(rec.status, dto.requestedStatus);
    if (problem) throw new BadRequestException(problem);
    if (await this.prisma.attendanceAppeal.findUnique({ where: { recordId } })) throw new ConflictException('You have already appealed this class.');
    const a = await this.prisma.attendanceAppeal.create({ data: { institutionId: st.institutionId, sessionId: rec.sessionId, studentId: st.id, recordId, fromStatus: rec.status, requestedStatus: dto.requestedStatus, reason: dto.reason.trim() } });
    await this.prisma.attendanceEvent.create({ data: { institutionId: st.institutionId, sessionId: rec.sessionId, studentId: st.id, type: 'APPEAL_SUBMITTED', detail: { from: rec.status, requested: dto.requestedStatus, reason: dto.reason.trim() } as any, actorUserId: userId } });
    await this.audit.log({ institutionId: st.institutionId, actorUserId: userId, action: 'attendance.appeal_submit', entityType: 'AttendanceAppeal', entityId: a.id, after: { course: rec.session.courseCode, from: rec.status, requested: dto.requestedStatus }, reason: dto.reason.trim(), ipAddress: ip });
    await this.tell(st.institutionId, rec.session.lecturer.userId, `Attendance appeal: ${rec.session.courseCode}`, `${st.firstName} ${st.lastName} asks to change ${rec.status.toLowerCase()} to ${dto.requestedStatus.toLowerCase()}.`);
    return { id: a.id };
  }

  async mine(userId: string) {
    const st = await this.studentOf(userId);
    const rows = await this.prisma.attendanceAppeal.findMany({ where: { studentId: st.id }, orderBy: { createdAt: 'desc' }, include: { session: { select: { courseCode: true, startsAt: true } } } });
    return rows.map((a) => ({ id: a.id, recordId: a.recordId, course: a.session.courseCode, date: a.session.startsAt, from: a.fromStatus, requested: a.requestedStatus, reason: a.reason, status: a.status, response: a.response, finalStatus: a.finalStatus, decidedAt: a.decidedAt }));
  }

  // ───────── lecturer ─────────
  async list(userId: string, status?: string) {
    const l = await this.lecturerOf(userId);
    const rows = await this.prisma.attendanceAppeal.findMany({
      where: { session: { lecturerId: l.id }, ...(status === 'PENDING' || status === 'ACCEPTED' || status === 'DECLINED' ? { status } : {}) },
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }], take: 100,
      include: { session: { select: { courseCode: true, courseTitle: true, startsAt: true } }, student: { select: { firstName: true, lastName: true, universityId: true, matricNumber: true } }, record: { select: { status: true } } },
    });
    return rows.map((a) => ({
      id: a.id, student: `${a.student.lastName} ${a.student.firstName}`, universityId: a.student.universityId, matricNumber: a.student.matricNumber,
      course: a.session.courseCode, title: a.session.courseTitle, date: a.session.startsAt, currentStatus: a.record.status, from: a.fromStatus, requested: a.requestedStatus,
      reason: a.reason, status: a.status, response: a.response, finalStatus: a.finalStatus, createdAt: a.createdAt, decidedAt: a.decidedAt,
    }));
  }

  /** The lecturer's decision is final. Accepting changes the mark through the usual correction, so the original stays on record. */
  async decide(userId: string, id: string, dto: DecideAppealDto, ip?: string) {
    const l = await this.lecturerOf(userId);
    const a = await this.prisma.attendanceAppeal.findFirst({ where: { id, session: { lecturerId: l.id } }, include: { session: true, student: true } });
    if (!a) throw new NotFoundException('Appeal not found');
    if (a.status !== 'PENDING') throw new ConflictException('This appeal has already been decided.');
    const response = dto.response?.trim() || null;
    if (!dto.accept && !response) throw new BadRequestException('Give the student a reason for declining.');
    let finalStatus: string | null = null;
    if (dto.accept) {
      finalStatus = dto.status ?? a.requestedStatus;
      const note = `Appeal accepted${response ? `: ${response}` : ''}. Student's reason: ${a.reason}`;
      await this.attendance.correct(userId, a.sessionId, a.studentId, { status: finalStatus as any, reason: note.slice(0, 500) }, ip);
    }
    await this.prisma.attendanceAppeal.update({ where: { id }, data: { status: dto.accept ? 'ACCEPTED' : 'DECLINED', response, finalStatus, decidedById: userId, decidedAt: new Date() } });
    await this.prisma.attendanceEvent.create({ data: { institutionId: a.institutionId, sessionId: a.sessionId, studentId: a.studentId, type: dto.accept ? 'APPEAL_ACCEPTED' : 'APPEAL_DECLINED', detail: { from: a.fromStatus, requested: a.requestedStatus, final: finalStatus, response } as any, actorUserId: userId } });
    await this.audit.log({ institutionId: a.institutionId, actorUserId: userId, action: dto.accept ? 'attendance.appeal_accept' : 'attendance.appeal_decline', entityType: 'AttendanceAppeal', entityId: id, before: { status: a.fromStatus }, after: { status: finalStatus ?? a.fromStatus }, reason: response ?? undefined, ipAddress: ip });
    await this.tell(a.institutionId, a.student.userId, `Attendance appeal ${dto.accept ? 'accepted' : 'declined'}: ${a.session.courseCode}`, dto.accept ? `Your mark is now ${finalStatus!.toLowerCase()}.${response ? ` ${response}` : ''}` : (response ?? ''));
    return { status: dto.accept ? 'ACCEPTED' : 'DECLINED' };
  }
}
