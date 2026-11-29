import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class NotificationsService {
  private readonly log = new Logger('Notifications');
  constructor(private prisma: PrismaService) {}

  /** Stores a notification for each person. Shown in the app's notification list. */
  async notifyUsers(institutionId: string, userIds: string[], n: { type: string; title: string; body: string }) {
    const ids = Array.from(new Set(userIds));
    for (let i = 0; i < ids.length; i += 500) {
      await this.prisma.notification.createMany({
        data: ids.slice(i, i + 500).map((userId) => ({ institutionId, userId, type: n.type, title: n.title.slice(0, 200), body: n.body.slice(0, 1000) })),
      });
    }
    return ids.length;
  }

  /** A failed notification must never undo the action that caused it. */
  private async safe(fn: () => Promise<unknown>) {
    try { await fn(); } catch (e: any) { this.log.warn(`Notification not sent: ${e?.message ?? e}`); }
  }

  async offeringAudience(offeringId: string, who: { students?: boolean; lecturers?: boolean } = { students: true, lecturers: true }) {
    const ids: string[] = [];
    if (who.students !== false) {
      const regs = await this.prisma.courseRegistration.findMany({ where: { offeringId, status: 'REGISTERED' }, select: { student: { select: { userId: true } } } });
      ids.push(...regs.map((r) => r.student.userId));
    }
    if (who.lecturers !== false) {
      const lec = await this.prisma.lecturerCourseAssignment.findMany({ where: { offeringId, isActive: true }, select: { lecturer: { select: { userId: true } } } });
      ids.push(...lec.map((l) => l.lecturer.userId));
    }
    return ids;
  }

  notifyOffering(institutionId: string, offeringId: string, n: { type: string; title: string; body: string }, who?: { students?: boolean; lecturers?: boolean }) {
    return this.safe(async () => this.notifyUsers(institutionId, await this.offeringAudience(offeringId, who), n));
  }

  assignmentPosted(assignmentId: string) {
    return this.safe(async () => {
      const a = await this.prisma.assignment.findUnique({ where: { id: assignmentId }, include: { offering: { include: { course: true } } } });
      if (!a || a.status !== 'PUBLISHED') return;
      await this.notifyUsers(a.institutionId, await this.offeringAudience(a.offeringId, { students: true, lecturers: false }), {
        type: 'ASSIGNMENT', title: `New assignment: ${a.offering.course.code}`, body: `${a.title}. Due ${a.deadline.toISOString().slice(0, 10)}.`,
      });
    });
  }

  marksReleased(assignmentId: string, since: Date) {
    return this.safe(async () => {
      const subs = await this.prisma.submission.findMany({ where: { assignmentId, released: true, releasedAt: { gte: since } }, include: { student: { select: { userId: true } }, assignment: { include: { offering: { include: { course: true } } } } } });
      if (!subs.length) return;
      const a = subs[0].assignment;
      await this.notifyUsers(a.institutionId, subs.map((s) => s.student.userId), { type: 'RESULT', title: `Marks released: ${a.offering.course.code}`, body: `Your marks for "${a.title}" are ready.` });
    });
  }

  gradeReleased(submissionId: string) {
    return this.safe(async () => {
      const s = await this.prisma.submission.findUnique({ where: { id: submissionId }, include: { student: { select: { userId: true } }, assignment: { include: { offering: { include: { course: true } } } } } });
      if (!s || !s.released) return;
      await this.notifyUsers(s.institutionId, [s.student.userId], { type: 'RESULT', title: `Marks released: ${s.assignment.offering.course.code}`, body: `Your marks for "${s.assignment.title}" are ready.` });
    });
  }

  async list(userId: string) {
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      this.prisma.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { unread, items: items.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, read: !!n.readAt, createdAt: n.createdAt })) };
  }

  async markRead(userId: string, ids?: string[]) {
    const r = await this.prisma.notification.updateMany({ where: { userId, readAt: null, ...(ids?.length ? { id: { in: ids } } : {}) }, data: { readAt: new Date() } });
    return { marked: r.count };
  }
}
