import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AttendanceSession, AttendanceStatus, Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import * as QRCode from 'qrcode';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { AttendancePolicy, buildPayload, classify, DEFAULT_POLICY, haversineM, parsePayload, qrWindow, signQr, verifyQr } from './attendance.util';
import { CorrectionDto, CreateAttendanceSessionDto, ScanDto } from './attendance.dto';

type Tx = Prisma.TransactionClient;
const UUID = /^[0-9a-f-]{36}$/i;
const STATUSES: AttendanceStatus[] = ['PRESENT', 'LATE', 'ABSENT', 'EXCUSED'];

@Injectable()
export class AttendanceService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private rotation() { return Number(process.env.QR_ROTATION_SECONDS) || 20; }

  private async policy(institutionId: string): Promise<AttendancePolicy> {
    const inst = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { settings: true } });
    return { ...DEFAULT_POLICY, ...(((inst?.settings as any)?.attendancePolicy) ?? {}) };
  }

  private async lecturerOf(userId: string) {
    const l = await this.prisma.lecturer.findUnique({ where: { userId }, include: { department: true } });
    if (!l) throw new ForbiddenException('Lecturer profile not found');
    return l;
  }

  private async own(userId: string, sessionId: string) {
    const lecturer = await this.lecturerOf(userId);
    const session = await this.prisma.attendanceSession.findFirst({ where: { id: sessionId, lecturerId: lecturer.id } });
    if (!session) throw new NotFoundException('Session not found');
    return { lecturer, session };
  }

  private ev(tx: Tx, d: { institutionId: string; sessionId: string; studentId?: string; type: string; detail?: unknown; actorUserId?: string }) {
    return tx.attendanceEvent.create({ data: { institutionId: d.institutionId, sessionId: d.sessionId, studentId: d.studentId, type: d.type, detail: (d.detail ?? {}) as any, actorUserId: d.actorUserId } });
  }

  // ───────── lecturer: sessions ─────────
  async createSession(userId: string, dto: CreateAttendanceSessionDto, ip?: string) {
    const lecturer = await this.lecturerOf(userId);
    const policy = await this.policy(lecturer.institutionId);
    const assignment = await this.prisma.lecturerCourseAssignment.findFirst({
      where: { lecturerId: lecturer.id, offeringId: dto.offeringId, isActive: true },
      include: { offering: { include: { course: true } } },
    });
    if (!assignment) throw new ForbiddenException('You are not assigned to this course.');

    if (dto.accuracy > policy.maxLecturerAccuracyM) {
      throw new BadRequestException(`Your location accuracy is ${Math.round(dto.accuracy)} m, which is not precise enough. Move near a window or an open area and try again.`);
    }
    if (dto.radiusM < policy.minRadiusM || dto.radiusM > policy.maxRadiusM) throw new BadRequestException(`Radius must be between ${policy.minRadiusM} and ${policy.maxRadiusM} metres.`);
    if (dto.graceMinutes > policy.maxGraceMinutes) throw new BadRequestException(`Grace period cannot exceed ${policy.maxGraceMinutes} minutes.`);
    if (dto.registrationMinutes > policy.maxRegistrationMinutes) throw new BadRequestException(`Registration window cannot exceed ${policy.maxRegistrationMinutes} minutes.`);
    if (dto.durationMinutes > policy.maxDurationMinutes) throw new BadRequestException(`Class duration cannot exceed ${policy.maxDurationMinutes} minutes.`);
    if (dto.registrationMinutes > dto.durationMinutes) throw new BadRequestException('The registration window cannot be longer than the class.');

    // Close anything that has run past its end, then refuse a second live session for the same course.
    const stale = await this.prisma.attendanceSession.findMany({ where: { offeringId: dto.offeringId, status: 'OPEN', monitoringEndsAt: { lte: new Date() } }, select: { id: true } });
    for (const s of stale) await this.finalize(s.id, null);
    const live = await this.prisma.attendanceSession.findFirst({ where: { offeringId: dto.offeringId, status: 'OPEN' } });
    if (live) throw new ConflictException('An attendance session is already open for this course. Close it first.');

    const now = new Date();
    const c = assignment.offering.course;
    const config = { radiusM: dto.radiusM, graceMinutes: dto.graceMinutes, registrationMinutes: dto.registrationMinutes, durationMinutes: dto.durationMinutes, classGroup: dto.classGroup ?? null, policy };
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.attendanceSession.create({
        data: {
          institutionId: lecturer.institutionId, lecturerId: lecturer.id, offeringId: dto.offeringId, semesterId: assignment.offering.semesterId,
          lecturerName: `${lecturer.firstName} ${lecturer.lastName}`, lecturerUniversityId: lecturer.universityId,
          courseCode: c.code, courseTitle: c.title, departmentName: lecturer.department?.name ?? null, classGroup: dto.classGroup,
          gpsLatitude: dto.latitude, gpsLongitude: dto.longitude, gpsAccuracyM: dto.accuracy, gpsCapturedAt: now,
          geofenceRadiusM: dto.radiusM, startsAt: now, graceMinutes: dto.graceMinutes,
          registrationClosesAt: new Date(now.getTime() + dto.registrationMinutes * 60000),
          monitoringEndsAt: new Date(now.getTime() + dto.durationMinutes * 60000),
          qrSecret: randomBytes(32).toString('hex'), configSnapshot: config as any,
        },
      });
      await this.ev(tx, { institutionId: s.institutionId, sessionId: s.id, type: 'SESSION_CREATED', detail: config, actorUserId: userId });
      await this.audit.log({ institutionId: s.institutionId, actorUserId: userId, action: 'attendance.session_create', entityType: 'AttendanceSession', entityId: s.id, after: { courseCode: c.code, ...config, gpsAccuracyM: dto.accuracy }, ipAddress: ip }, tx);
      return { id: s.id };
    }, { timeout: 20000 });
  }

  /** Closes the session and marks every registered student who never scanned as ABSENT. Safe to call twice. */
  async finalize(sessionId: string, closedById: string | null) {
    await this.prisma.$transaction(async (tx) => {
      const upd = await tx.attendanceSession.updateMany({ where: { id: sessionId, status: 'OPEN' }, data: { status: 'CLOSED', closedAt: new Date(), closedById } });
      if (upd.count === 0) return;
      const s = await tx.attendanceSession.findUnique({ where: { id: sessionId } });
      const regs = await tx.courseRegistration.findMany({ where: { offeringId: s.offeringId, status: 'REGISTERED' }, select: { studentId: true } });
      const have = new Set((await tx.attendanceRecord.findMany({ where: { sessionId }, select: { studentId: true } })).map((r) => r.studentId));
      const missing = regs.filter((r) => !have.has(r.studentId));
      if (missing.length) {
        await tx.attendanceRecord.createMany({ data: missing.map((m) => ({ institutionId: s.institutionId, sessionId, studentId: m.studentId, status: 'ABSENT' as const })), skipDuplicates: true });
      }
      await this.ev(tx, { institutionId: s.institutionId, sessionId, type: 'SESSION_CLOSED', detail: { absentMarked: missing.length, by: closedById ? 'lecturer' : 'timer' }, actorUserId: closedById ?? undefined });
    }, { timeout: 30000 });
  }

  private async fresh(s: AttendanceSession): Promise<AttendanceSession> {
    if (s.status === 'OPEN' && s.monitoringEndsAt <= new Date()) {
      await this.finalize(s.id, null);
      return this.prisma.attendanceSession.findUnique({ where: { id: s.id } });
    }
    return s;
  }

  async closeSession(userId: string, sessionId: string, ip?: string) {
    const { session } = await this.own(userId, sessionId);
    await this.finalize(session.id, userId);
    await this.audit.log({ institutionId: session.institutionId, actorUserId: userId, action: 'attendance.session_close', entityType: 'AttendanceSession', entityId: session.id, ipAddress: ip });
    return this.detail(userId, sessionId);
  }

  async extend(userId: string, sessionId: string, minutes: number, ip?: string) {
    const { session } = await this.own(userId, sessionId);
    const s = await this.fresh(session);
    if (s.status !== 'OPEN') throw new BadRequestException('This session is already closed.');
    const policy = await this.policy(s.institutionId);
    if (minutes > policy.maxExtensionMinutes) throw new BadRequestException(`You can extend by at most ${policy.maxExtensionMinutes} minutes at a time.`);
    const add = minutes * 60000;
    await this.prisma.$transaction(async (tx) => {
      await tx.attendanceSession.update({ where: { id: s.id }, data: { registrationClosesAt: new Date(s.registrationClosesAt.getTime() + add), monitoringEndsAt: new Date(s.monitoringEndsAt.getTime() + add) } });
      await this.ev(tx, { institutionId: s.institutionId, sessionId: s.id, type: 'SESSION_EXTENDED', detail: { minutes }, actorUserId: userId });
      await this.audit.log({ institutionId: s.institutionId, actorUserId: userId, action: 'attendance.session_extend', entityType: 'AttendanceSession', entityId: s.id, after: { minutes }, ipAddress: ip }, tx);
    });
    return this.detail(userId, sessionId);
  }

  async currentQr(userId: string, sessionId: string) {
    const { session } = await this.own(userId, sessionId);
    const s = await this.fresh(session);
    const now = Date.now();
    if (s.status !== 'OPEN') return { open: false, message: 'This session is closed.' };
    if (now > s.registrationClosesAt.getTime()) return { open: false, message: 'The registration window has ended. You can extend the session if students still need to register.' };
    const rot = this.rotation();
    const w = qrWindow(now, rot);
    const payload = buildPayload(s.id, w, signQr(s.qrSecret, s.id, w));
    const image = await QRCode.toDataURL(payload, { margin: 1, width: 420, errorCorrectionLevel: 'M' });
    return { open: true, payload, image, refreshInSeconds: rot };
  }

  async detail(userId: string, sessionId: string) {
    const { session } = await this.own(userId, sessionId);
    const s = await this.fresh(session);
    const [regs, records] = await Promise.all([
      this.prisma.courseRegistration.findMany({ where: { offeringId: s.offeringId, status: 'REGISTERED' }, select: { studentId: true } }),
      this.prisma.attendanceRecord.findMany({ where: { sessionId: s.id } }),
    ]);
    const ids = Array.from(new Set([...regs.map((r) => r.studentId), ...records.map((r) => r.studentId)]));
    const students = await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, universityId: true, matricNumber: true } });
    const byStudent = new Map(records.map((r) => [r.studentId, r]));
    const roster = students
      .map((st) => ({ studentId: st.id, name: `${st.lastName} ${st.firstName}`, universityId: st.universityId, matricNumber: st.matricNumber, status: byStudent.get(st.id)?.status ?? 'NOT_SCANNED', scannedAt: byStudent.get(st.id)?.scannedAt ?? null }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const counts: Record<string, number> = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0, NOT_SCANNED: 0 };
    for (const r of roster) counts[r.status] = (counts[r.status] ?? 0) + 1;
    return {
      id: s.id, courseCode: s.courseCode, courseTitle: s.courseTitle, classGroup: s.classGroup, status: s.status,
      startsAt: s.startsAt, graceMinutes: s.graceMinutes, registrationClosesAt: s.registrationClosesAt, monitoringEndsAt: s.monitoringEndsAt,
      geofenceRadiusM: s.geofenceRadiusM, gpsAccuracyM: s.gpsAccuracyM, counts, roster,
    };
  }

  async listMine(userId: string) {
    const lecturer = await this.lecturerOf(userId);
    let sessions = await this.prisma.attendanceSession.findMany({ where: { lecturerId: lecturer.id }, orderBy: { startsAt: 'desc' }, take: 30 });
    for (const s of sessions) if (s.status === 'OPEN' && s.monitoringEndsAt <= new Date()) await this.finalize(s.id, null);
    sessions = await this.prisma.attendanceSession.findMany({ where: { lecturerId: lecturer.id }, orderBy: { startsAt: 'desc' }, take: 30 });
    return this.withCounts(sessions);
  }

  private async withCounts(sessions: AttendanceSession[]) {
    const g = await this.prisma.attendanceRecord.groupBy({ by: ['sessionId', 'status'], where: { sessionId: { in: sessions.map((s) => s.id) } }, _count: { _all: true } });
    return sessions.map((s) => {
      const c: Record<string, number> = { PRESENT: 0, LATE: 0, ABSENT: 0, EXCUSED: 0 };
      g.filter((x) => x.sessionId === s.id).forEach((x) => { c[x.status] = x._count._all; });
      return { id: s.id, courseCode: s.courseCode, courseTitle: s.courseTitle, lecturerName: s.lecturerName, classGroup: s.classGroup, status: s.status, startsAt: s.startsAt, counts: c };
    });
  }

  async correct(userId: string, sessionId: string, studentId: string, dto: CorrectionDto, ip?: string) {
    const { session } = await this.own(userId, sessionId);
    const registered = await this.prisma.courseRegistration.findFirst({ where: { offeringId: session.offeringId, studentId, status: 'REGISTERED' } });
    const existing = await this.prisma.attendanceRecord.findUnique({ where: { sessionId_studentId: { sessionId, studentId } } });
    if (!registered && !existing) throw new BadRequestException('That student is not registered for this course.');
    await this.prisma.$transaction(async (tx) => {
      // The original outcome is preserved in the event history, never overwritten silently.
      const rec = await tx.attendanceRecord.upsert({
        where: { sessionId_studentId: { sessionId, studentId } },
        update: { status: dto.status, decidedAt: new Date() },
        create: { institutionId: session.institutionId, sessionId, studentId, status: dto.status },
      });
      await this.ev(tx, { institutionId: session.institutionId, sessionId, studentId, type: 'LECTURER_CORRECTION', detail: { before: existing?.status ?? 'NOT_SCANNED', after: dto.status, reason: dto.reason }, actorUserId: userId });
      await this.audit.log({ institutionId: session.institutionId, actorUserId: userId, action: 'attendance.correction', entityType: 'AttendanceRecord', entityId: rec.id, before: { status: existing?.status ?? 'NOT_SCANNED' }, after: { status: dto.status }, reason: dto.reason, ipAddress: ip }, tx);
    });
    return { ok: true };
  }

  async exportCsv(userId: string, sessionId: string) {
    const d = await this.detail(userId, sessionId);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = d.roster.map((r) => [r.name, r.universityId, r.matricNumber, r.status, r.scannedAt ? new Date(r.scannedAt).toISOString() : ''].map(esc).join(','));
    return [['Name', 'University ID', 'Matric number', 'Status', 'Scanned at'].map(esc).join(','), ...rows].join('\n');
  }

  // ───────── student ─────────
  async scan(userId: string, dto: ScanDto) {
    const student = await this.prisma.student.findUnique({ where: { userId } });
    if (!student) throw new ForbiddenException('Student profile not found');
    const bad = new BadRequestException('This QR code is not valid for attendance.');
    const parsed = parsePayload(dto.payload);
    if (!parsed || !UUID.test(parsed.sessionId)) throw bad;
    let session = await this.prisma.attendanceSession.findUnique({ where: { id: parsed.sessionId } });
    if (!session || session.institutionId !== student.institutionId) throw bad;
    session = await this.fresh(session);
    if (session.status !== 'OPEN') throw new BadRequestException('Attendance for this session is closed.');

    const rot = this.rotation();
    const cur = qrWindow(Date.now(), rot);
    const okWindow = (parsed.window === cur || parsed.window === cur - 1) && verifyQr(session.qrSecret, session.id, parsed.window, parsed.sig);
    if (!okWindow) throw new BadRequestException("This QR code has expired. Please scan the code that is currently on the lecturer's screen.");

    const policy = await this.policy(session.institutionId);
    const now = new Date();
    const effective = new Date(now.getTime() - policy.processingAllowanceSeconds * 1000); // fairness for slow networks
    if (effective > session.registrationClosesAt) throw new BadRequestException('Attendance registration has closed for this session.');

    const registered = await this.prisma.courseRegistration.findFirst({ where: { studentId: student.id, offeringId: session.offeringId, status: 'REGISTERED' } });
    if (!registered) {
      await this.ev(this.prisma, { institutionId: session.institutionId, sessionId: session.id, studentId: student.id, type: 'SCAN_REJECTED', detail: { reason: 'not_registered' } });
      throw new ForbiddenException('You are not registered for this course.');
    }
    const existing = await this.prisma.attendanceRecord.findUnique({ where: { sessionId_studentId: { sessionId: session.id, studentId: student.id } } });
    if (existing) return { message: 'Your attendance was already recorded.', courseCode: session.courseCode, alreadyRecorded: true };

    if (dto.accuracy > policy.maxStudentAccuracyM) throw new BadRequestException('We could not get a precise location. Move to an open area and try again.');
    const distance = haversineM(session.gpsLatitude, session.gpsLongitude, dto.latitude, dto.longitude);
    const within = distance <= session.geofenceRadiusM;
    if (!within) {
      await this.ev(this.prisma, { institutionId: session.institutionId, sessionId: session.id, studentId: student.id, type: 'SCAN_REJECTED', detail: { reason: 'outside_geofence', distanceM: Math.round(distance), accuracyM: Math.round(dto.accuracy) } });
      throw new BadRequestException('You appear to be outside the class location.');
    }

    const status = classify(effective.getTime(), session.startsAt.getTime(), session.graceMinutes);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.attendanceRecord.create({
          data: {
            institutionId: session.institutionId, sessionId: session.id, studentId: student.id, status, scannedAt: now,
            studentLatitude: dto.latitude, studentLongitude: dto.longitude, studentAccuracyM: dto.accuracy, distanceM: distance, withinGeofence: true,
            verification: { qr: 'passed', location: 'passed', face: 'not_enforced', device: 'not_enforced' },
          },
        });
        await this.ev(tx, { institutionId: session.institutionId, sessionId: session.id, studentId: student.id, type: 'SCAN_ACCEPTED', detail: { status, distanceM: Math.round(distance) } });
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return { message: 'Your attendance was already recorded.', courseCode: session.courseCode, alreadyRecorded: true };
      throw e;
    }
    return { message: 'Attendance recorded.', courseCode: session.courseCode };
  }

  async history(userId: string) {
    const student = await this.prisma.student.findUnique({ where: { userId } });
    if (!student) throw new ForbiddenException('Student profile not found');
    const rows = await this.prisma.attendanceRecord.findMany({
      where: { studentId: student.id }, orderBy: { createdAt: 'desc' }, take: 100,
      include: { session: { select: { courseCode: true, courseTitle: true, startsAt: true, classGroup: true } } },
    });
    return rows.map((r) => ({ id: r.id, courseCode: r.session.courseCode, courseTitle: r.session.courseTitle, date: r.session.startsAt, status: r.status, scannedAt: r.scannedAt }));
  }

  // ───────── admin ─────────
  async adminSessions(institutionId: string) {
    const sessions = await this.prisma.attendanceSession.findMany({ where: { institutionId }, orderBy: { startsAt: 'desc' }, take: 50 });
    return this.withCounts(sessions);
  }
}
