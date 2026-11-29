import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { attendancePercent, REPORT_DEFAULTS } from './attendance-math';

const CODE: Record<string, string> = { PRESENT: 'P', LATE: 'L', ABSENT: 'A', EXCUSED: 'E' };

@Injectable()
export class AttendanceReportsService {
  constructor(private prisma: PrismaService) {}

  private async settings(institutionId: string) {
    const inst = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { settings: true } });
    return { ...REPORT_DEFAULTS, ...(((inst?.settings as any)?.attendancePolicy) ?? {}) } as typeof REPORT_DEFAULTS;
  }

  /** Live from the records every time, so it is always current. Only closed sessions are counted. */
  async report(institutionId: string, offeringId: string) {
    const offering = await this.prisma.courseOffering.findFirst({
      where: { id: offeringId, institutionId }, include: { course: true, semester: { include: { session: true } } },
    });
    if (!offering) throw new NotFoundException('Course not found');
    const cfg = await this.settings(institutionId);
    const sessions = await this.prisma.attendanceSession.findMany({
      where: { offeringId, status: 'CLOSED' }, orderBy: { startsAt: 'asc' }, select: { id: true, startsAt: true, classGroup: true },
    });
    const sessionIds = sessions.map((s) => s.id);
    const [records, regs] = await Promise.all([
      sessionIds.length ? this.prisma.attendanceRecord.findMany({ where: { sessionId: { in: sessionIds } }, select: { studentId: true, sessionId: true, status: true } }) : Promise.resolve([]),
      this.prisma.courseRegistration.findMany({ where: { offeringId, status: 'REGISTERED' }, select: { studentId: true } }),
    ]);
    const ids = Array.from(new Set([...regs.map((r) => r.studentId), ...records.map((r) => r.studentId)]));
    const students = await this.prisma.student.findMany({ where: { id: { in: ids } }, select: { id: true, firstName: true, lastName: true, universityId: true, matricNumber: true } });

    const cell = new Map<string, string>(); // studentId|sessionId -> status
    records.forEach((r) => cell.set(`${r.studentId}|${r.sessionId}`, r.status));

    const rows = students.map((st) => {
      const c = { present: 0, late: 0, absent: 0, excused: 0 };
      const marks = sessions.map((s) => {
        const status = cell.get(`${st.id}|${s.id}`);
        if (status === 'PRESENT') c.present++; else if (status === 'LATE') c.late++; else if (status === 'ABSENT') c.absent++; else if (status === 'EXCUSED') c.excused++;
        return status ? CODE[status] ?? '?' : '-'; // "-" = not enrolled at that session
      });
      const p = attendancePercent(c, cfg.lateCountsAsAttended);
      return {
        studentId: st.id, name: `${st.lastName} ${st.firstName}`, universityId: st.universityId, matricNumber: st.matricNumber,
        ...c, counted: p.total, attended: p.attended, percent: p.percent,
        belowThreshold: p.percent !== null && p.percent < cfg.attendanceThresholdPercent, marks,
      };
    }).sort((a, b) => a.name.localeCompare(b.name));

    return {
      offeringId, course: { code: offering.course.code, title: offering.course.title },
      semester: `${offering.semester.name}, ${offering.semester.session.name}`,
      sessionsHeld: sessions.length, firstSessionAt: sessions[0]?.startsAt ?? null, lastSessionAt: sessions[sessions.length - 1]?.startsAt ?? null,
      thresholdPercent: cfg.attendanceThresholdPercent, lateCountsAsAttended: cfg.lateCountsAsAttended,
      sessions: sessions.map((s) => ({
        id: s.id, date: s.startsAt, classGroup: s.classGroup,
        present: rows.filter((r) => cell.get(`${r.studentId}|${s.id}`) === 'PRESENT').length,
        late: rows.filter((r) => cell.get(`${r.studentId}|${s.id}`) === 'LATE').length,
        absent: rows.filter((r) => cell.get(`${r.studentId}|${s.id}`) === 'ABSENT').length,
      })),
      students: rows,
    };
  }

  /** CSV that opens in Excel or Google Sheets. */
  csv(r: Awaited<ReturnType<AttendanceReportsService['report']>>) {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const line = (a: unknown[]) => a.map(esc).join(',');
    const d = (x: Date | string) => new Date(x).toISOString().slice(0, 10);
    const out: string[] = [
      line(['Course', `${r.course.code} ${r.course.title}`]),
      line(['Semester', r.semester]),
      line(['Report generated', new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC']),
      line(['Sessions held (closed)', r.sessionsHeld]),
      line(['First session', r.firstSessionAt ? d(r.firstSessionAt) : '']),
      line(['Minimum attendance', `${r.thresholdPercent}%`]),
      line(['Rules', `Late ${r.lateCountsAsAttended ? 'counts' : 'does not count'} as attended. Excused sessions are left out of the total. P=present L=late A=absent E=excused -=not enrolled yet`]),
      '',
      line(['Name', 'University ID', 'Matric number', 'Present', 'Late', 'Absent', 'Excused', 'Sessions counted', 'Attended', 'Percentage', 'Status', ...r.sessions.map((s, i) => `S${i + 1} ${d(s.date)}`)]),
      ...r.students.map((s) => line([s.name, s.universityId, s.matricNumber, s.present, s.late, s.absent, s.excused, s.counted, s.attended, s.percent === null ? '' : `${s.percent}%`, s.percent === null ? 'No data yet' : s.belowThreshold ? 'Below minimum' : 'OK', ...s.marks])),
    ];
    return '\uFEFF' + out.join('\r\n');
  }

  async lecturerCourses(userId: string) {
    const lecturer = await this.prisma.lecturer.findUnique({ where: { userId } });
    if (!lecturer) throw new ForbiddenException('Lecturer profile not found');
    const rows = await this.prisma.lecturerCourseAssignment.findMany({
      where: { lecturerId: lecturer.id, isActive: true },
      include: { offering: { include: { course: true, semester: { include: { session: true } } } } },
    });
    return this.withCounts(rows.map((r) => r.offering));
  }

  async adminCourses(institutionId: string) {
    const g = await this.prisma.attendanceSession.groupBy({ by: ['offeringId'], where: { institutionId }, _count: { _all: true } });
    const offerings = await this.prisma.courseOffering.findMany({
      where: { id: { in: g.map((x) => x.offeringId) } }, include: { course: true, semester: { include: { session: true } } },
    });
    return this.withCounts(offerings);
  }

  private async withCounts(offerings: any[]) {
    const closed = await this.prisma.attendanceSession.groupBy({ by: ['offeringId'], where: { offeringId: { in: offerings.map((o) => o.id) }, status: 'CLOSED' }, _count: { _all: true } });
    const open = await this.prisma.attendanceSession.findMany({ where: { offeringId: { in: offerings.map((o) => o.id) }, status: 'OPEN' }, select: { offeringId: true } });
    return offerings.map((o) => ({
      offeringId: o.id, code: o.course.code, title: o.course.title, semester: `${o.semester.name}, ${o.semester.session.name}`,
      sessionsHeld: closed.find((c) => c.offeringId === o.id)?._count._all ?? 0, hasOpenSession: open.some((x) => x.offeringId === o.id),
    }));
  }

  async lecturerMayView(userId: string, offeringId: string) {
    const lecturer = await this.prisma.lecturer.findUnique({ where: { userId } });
    const ok = lecturer && await this.prisma.lecturerCourseAssignment.findFirst({ where: { lecturerId: lecturer.id, offeringId, isActive: true } });
    if (!ok) throw new ForbiddenException('You are not assigned to this course.');
    return lecturer!.institutionId;
  }

  /** A student's own percentage in each course they are registered for. */
  async studentSummary(userId: string) {
    const student = await this.prisma.student.findUnique({ where: { userId } });
    if (!student) throw new ForbiddenException('Student profile not found');
    const cfg = await this.settings(student.institutionId);
    const regs = await this.prisma.courseRegistration.findMany({
      where: { studentId: student.id, status: 'REGISTERED' }, include: { offering: { include: { course: true, semester: { include: { session: true } } } } },
    });
    const offeringIds = regs.map((r) => r.offeringId);
    const [recs, held] = await Promise.all([
      this.prisma.attendanceRecord.findMany({ where: { studentId: student.id, session: { offeringId: { in: offeringIds }, status: 'CLOSED' } }, select: { status: true, session: { select: { offeringId: true } } } }),
      this.prisma.attendanceSession.groupBy({ by: ['offeringId'], where: { offeringId: { in: offeringIds }, status: 'CLOSED' }, _count: { _all: true } }),
    ]);
    return regs.map((r) => {
      const c = { present: 0, late: 0, absent: 0, excused: 0 };
      recs.filter((x) => x.session.offeringId === r.offeringId).forEach((x) => {
        if (x.status === 'PRESENT') c.present++; else if (x.status === 'LATE') c.late++; else if (x.status === 'ABSENT') c.absent++; else if (x.status === 'EXCUSED') c.excused++;
      });
      const p = attendancePercent(c, cfg.lateCountsAsAttended);
      return {
        offeringId: r.offeringId, code: r.offering.course.code, title: r.offering.course.title,
        semester: `${r.offering.semester.name}, ${r.offering.semester.session.name}`,
        sessionsHeld: held.find((h) => h.offeringId === r.offeringId)?._count._all ?? 0, ...c, counted: p.total, attended: p.attended, percent: p.percent,
        thresholdPercent: cfg.attendanceThresholdPercent, belowThreshold: p.percent !== null && p.percent < cfg.attendanceThresholdPercent,
      };
    });
  }
}
