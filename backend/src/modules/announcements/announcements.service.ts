import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Announcement, AnnouncementAudience } from '@prisma/client';
import { AuthUser } from '../../common/auth-user';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AdminAnnouncementDto, LecturerAnnouncementDto } from './announcements.dto';

const NONE = '00000000-0000-0000-0000-000000000000'; // matches nothing, so a missing value never matches everything

@Injectable()
export class AnnouncementsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotificationsService) {}

  private view(a: Announcement) {
    return { id: a.id, title: a.title, body: a.body, audience: a.audience, isEmergency: a.isEmergency, authorName: a.authorName, authorRole: a.authorRole, createdAt: a.createdAt, expiresAt: a.expiresAt };
  }

  /** Who should be told, as user ids. */
  private async recipients(a: { institutionId: string; audience: AnnouncementAudience; departmentId?: string | null; programmeId?: string | null; level?: number | null; offeringId?: string | null }) {
    const inst = a.institutionId;
    const ids: string[] = [];
    if (a.audience === 'UNIVERSITY') {
      ids.push(...(await this.prisma.user.findMany({ where: { institutionId: inst, status: 'ACTIVE', role: { in: ['STUDENT', 'LECTURER'] } }, select: { id: true } })).map((u) => u.id));
    } else if (a.audience === 'DEPARTMENT') {
      ids.push(...(await this.prisma.student.findMany({ where: { institutionId: inst, programme: { departmentId: a.departmentId ?? NONE } }, select: { userId: true } })).map((s) => s.userId));
      ids.push(...(await this.prisma.lecturer.findMany({ where: { institutionId: inst, departmentId: a.departmentId ?? NONE }, select: { userId: true } })).map((l) => l.userId));
    } else if (a.audience === 'PROGRAMME') {
      ids.push(...(await this.prisma.student.findMany({ where: { institutionId: inst, programmeId: a.programmeId ?? NONE, ...(a.level ? { currentLevel: a.level } : {}) }, select: { userId: true } })).map((s) => s.userId));
    } else if (a.offeringId) {
      ids.push(...(await this.notify.offeringAudience(a.offeringId)));
    }
    return ids;
  }

  private async publish(base: Omit<Announcement, 'id' | 'createdAt'>) {
    const a = await this.prisma.announcement.create({ data: base });
    await this.notify.notifyUsers(a.institutionId, await this.recipients(a), { type: a.isEmergency ? 'EMERGENCY' : 'ANNOUNCEMENT', title: a.isEmergency ? `EMERGENCY: ${a.title}` : a.title, body: a.body });
    return a;
  }

  // ───────── administrators ─────────
  async adminCreate(actor: AuthUser, dto: AdminAnnouncementDto, ip?: string) {
    if (dto.audience === 'DEPARTMENT' && !dto.departmentId) throw new BadRequestException('Choose a department.');
    if (dto.audience === 'PROGRAMME' && !dto.programmeId) throw new BadRequestException('Choose a programme.');
    if (dto.audience === 'COURSE' && !dto.offeringId) throw new BadRequestException('Choose a course.');
    const checks = await Promise.all([
      dto.departmentId ? this.prisma.department.findFirst({ where: { id: dto.departmentId, institutionId: actor.institutionId } }) : true,
      dto.programmeId ? this.prisma.programme.findFirst({ where: { id: dto.programmeId, institutionId: actor.institutionId } }) : true,
      dto.offeringId ? this.prisma.courseOffering.findFirst({ where: { id: dto.offeringId, institutionId: actor.institutionId } }) : true,
    ]);
    if (checks.some((c) => !c)) throw new BadRequestException('One of the chosen groups does not exist.');
    const me = await this.prisma.user.findUnique({ where: { id: actor.userId }, select: { email: true, roleAssignments: { select: { role: { select: { name: true } } } } } });
    const a = await this.publish({
      institutionId: actor.institutionId, authorId: actor.userId, authorName: me?.email ?? 'Administration', authorRole: me?.roleAssignments.map((r) => r.role.name).join(', ') || 'ADMIN',
      audience: dto.audience, departmentId: dto.audience === 'DEPARTMENT' ? dto.departmentId! : null, programmeId: dto.audience === 'PROGRAMME' ? dto.programmeId! : null,
      level: dto.audience === 'PROGRAMME' ? dto.level ?? null : null, offeringId: dto.audience === 'COURSE' ? dto.offeringId! : null,
      title: dto.title.trim(), body: dto.body.trim(), isEmergency: !!dto.isEmergency, expiresAt: dto.expiresInDays ? new Date(Date.now() + dto.expiresInDays * 86400000) : null,
    });
    await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: a.isEmergency ? 'announcement.emergency' : 'announcement.publish', entityType: 'Announcement', entityId: a.id, after: { title: a.title, audience: a.audience }, ipAddress: ip });
    return this.view(a);
  }

  adminList(institutionId: string) {
    return this.prisma.announcement.findMany({ where: { institutionId }, orderBy: { createdAt: 'desc' }, take: 50 }).then((rows) => rows.map((a) => this.view(a)));
  }

  async withdraw(actor: AuthUser, id: string, ownOnly: boolean, ip?: string) {
    const a = await this.prisma.announcement.findFirst({ where: { id, institutionId: actor.institutionId, ...(ownOnly ? { authorId: actor.userId } : {}) } });
    if (!a) throw new NotFoundException('Announcement not found');
    await this.prisma.announcement.update({ where: { id }, data: { expiresAt: new Date() } });
    await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'announcement.withdraw', entityType: 'Announcement', entityId: id, before: { title: a.title }, ipAddress: ip });
    return { ok: true };
  }

  // ───────── lecturers: only to their own courses ─────────
  async lecturerCreate(userId: string, dto: LecturerAnnouncementDto, ip?: string) {
    const l = await this.prisma.lecturer.findUnique({ where: { userId } });
    if (!l) throw new ForbiddenException('Lecturer profile not found');
    const assigned = await this.prisma.lecturerCourseAssignment.findFirst({ where: { lecturerId: l.id, offeringId: dto.offeringId, isActive: true }, include: { offering: { include: { course: true } } } });
    if (!assigned) throw new ForbiddenException('You are not assigned to this course.');
    const a = await this.publish({
      institutionId: l.institutionId, authorId: userId, authorName: `${l.firstName} ${l.lastName}`, authorRole: 'LECTURER', audience: 'COURSE',
      departmentId: null, programmeId: null, level: null, offeringId: dto.offeringId, title: `${assigned.offering.course.code}: ${dto.title.trim()}`, body: dto.body.trim(), isEmergency: false, expiresAt: null,
    });
    await this.audit.log({ institutionId: l.institutionId, actorUserId: userId, action: 'announcement.publish', entityType: 'Announcement', entityId: a.id, after: { title: a.title, audience: 'COURSE' }, ipAddress: ip });
    return this.view(a);
  }

  // ───────── what each person sees ─────────
  private live() { return { OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] }; }

  async forStudent(userId: string) {
    const st = await this.prisma.student.findUnique({ where: { userId }, include: { programme: { select: { departmentId: true } } } });
    if (!st) throw new ForbiddenException('Student profile not found');
    const regs = (await this.prisma.courseRegistration.findMany({ where: { studentId: st.id, status: 'REGISTERED' }, select: { offeringId: true } })).map((r) => r.offeringId);
    const rows = await this.prisma.announcement.findMany({
      where: {
        institutionId: st.institutionId,
        AND: [this.live(), { OR: [
          { audience: 'UNIVERSITY' },
          { audience: 'DEPARTMENT', departmentId: st.programme?.departmentId ?? NONE },
          { audience: 'PROGRAMME', programmeId: st.programmeId ?? NONE, OR: [{ level: null }, { level: st.currentLevel ?? -1 }] },
          { audience: 'COURSE', offeringId: { in: regs } },
        ] }],
      },
      orderBy: [{ isEmergency: 'desc' }, { createdAt: 'desc' }], take: 50,
    });
    return rows.map((a) => this.view(a));
  }

  async forLecturer(userId: string) {
    const l = await this.prisma.lecturer.findUnique({ where: { userId } });
    if (!l) throw new ForbiddenException('Lecturer profile not found');
    const offerings = (await this.prisma.lecturerCourseAssignment.findMany({ where: { lecturerId: l.id, isActive: true }, select: { offeringId: true } })).map((o) => o.offeringId);
    const rows = await this.prisma.announcement.findMany({
      where: {
        institutionId: l.institutionId,
        AND: [this.live(), { OR: [{ audience: 'UNIVERSITY' }, { audience: 'DEPARTMENT', departmentId: l.departmentId ?? NONE }, { audience: 'COURSE', offeringId: { in: offerings } }, { authorId: userId }] }],
      },
      orderBy: [{ isEmergency: 'desc' }, { createdAt: 'desc' }], take: 50,
    });
    return rows.map((a) => ({ ...this.view(a), mine: a.authorId === userId }));
  }
}
