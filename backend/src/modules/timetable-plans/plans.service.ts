import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CorrectionKind, Prisma } from '@prisma/client';
import { AuthUser } from '../../common/auth-user';
import { signLink } from '../../common/signed-link';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FilesService, UploadedFileLike } from '../assignments/files.service';
import { GovernanceService } from '../governance/governance.service';
import { NotificationsService } from '../notifications/notifications.service';
import { fromMinutes, parseDate, toMinutes, WEEKDAYS } from '../timetable/timetable.util';
import { CorrectionDto, CreatePlanDto, EntryDto, ImportRowDto, UpdateEntryDto } from './plans.dto';
import { buildPdf, buildXlsx, Column, gridFromDocx, gridFromXlsx } from './plans-io';
import { ConflictCtx, detectConflicts, diffSnaps, EntryView, mapGrid, Snap } from './plans.util';

const LABEL = { ACADEMIC: 'academic', EXAM: 'examination' } as const;
const DOC_EXT = ['xlsx', 'xls', 'docx', 'pdf'];
const OPEN_FOR_OVERRIDE = ['DRAFT', 'REVIEW', 'PENDING_APPROVAL'];

@Injectable()
export class PlansService {
  constructor(
    private prisma: PrismaService, private audit: AuditService, private notify: NotificationsService,
    private gov: GovernanceService, private files: FilesService,
  ) {}

  // ───────────── loading and helpers ─────────────
  private async load(institutionId: string, id: string) {
    const v = await this.prisma.timetableVersion.findUnique({
      where: { id },
      include: {
        plan: { include: { semester: { include: { session: true } } } },
        entries: { orderBy: [{ dayOfWeek: 'asc' }, { date: 'asc' }, { startMinute: 'asc' }], include: { offering: { include: { course: true } }, venue: true, staff: { include: { lecturer: true } } } },
        documents: { include: { file: true }, orderBy: { createdAt: 'desc' } },
        corrections: { orderBy: { createdAt: 'desc' }, include: { lecturer: true } },
        overrides: true,
      },
    });
    if (!v || v.plan.institutionId !== institutionId) throw new NotFoundException('Timetable not found');
    return v;
  }

  async can(userId: string, key: string) {
    if (await this.gov.isSuper(userId)) return true;
    const asg = await this.prisma.userRoleAssignment.findMany({ where: { userId }, include: { role: { include: { permissions: { include: { permission: true } } } } } });
    return asg.some((a) => a.role.permissions.some((p) => p.permission.key === key));
  }

  private async adminIds(institutionId: string, permission: string) {
    const rows = await this.prisma.user.findMany({
      where: { institutionId, role: 'ADMIN', status: 'ACTIVE', roleAssignments: { some: { role: { OR: [{ name: 'SUPER_ADMIN' }, { permissions: { some: { permission: { key: permission } } } }] } } } },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }

  private async lecturerUserIds(v: Awaited<ReturnType<PlansService['load']>>) {
    const offs = Array.from(new Set(v.entries.map((e) => e.offeringId)));
    const asg = await this.prisma.lecturerCourseAssignment.findMany({ where: { offeringId: { in: offs }, isActive: true }, select: { lecturer: { select: { userId: true } } } });
    const staff = v.entries.flatMap((e) => e.staff.map((s) => s.lecturer.userId));
    return Array.from(new Set([...asg.map((a) => a.lecturer.userId), ...staff]));
  }

  private async studentUserIds(v: Awaited<ReturnType<PlansService['load']>>) {
    const offs = Array.from(new Set(v.entries.map((e) => e.offeringId)));
    const regs = await this.prisma.courseRegistration.findMany({ where: { offeringId: { in: offs }, status: 'REGISTERED' }, select: { student: { select: { userId: true } } } });
    return Array.from(new Set(regs.map((r) => r.student.userId)));
  }

  private tell(institutionId: string, userIds: string[], title: string, body: string) {
    if (!userIds.length) return Promise.resolve();
    return this.notify.notifyUsers(institutionId, userIds, { type: 'TIMETABLE', title, body }).catch(() => undefined);
  }

  private logAudit(actor: AuthUser, action: string, v: { id: string; versionNo: number; plan: { title: string; kind: string } }, extra: { reason?: string; after?: unknown; approvedById?: string } = {}, ip?: string) {
    return this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action, entityType: 'TimetableVersion', entityId: v.id, after: { plan: v.plan.title, kind: v.plan.kind, version: v.versionNo, ...(extra.after as object) }, reason: extra.reason, approvedById: extra.approvedById, ipAddress: ip });
  }

  private snaps(entries: Awaited<ReturnType<PlansService['load']>>['entries'], kind: string): Snap[] {
    return entries.map((e) => ({
      key: `${e.offeringId}|${e.studentGroup ?? ''}|${kind === 'ACADEMIC' ? e.dayOfWeek : e.date}`,
      label: `${e.offering.course.code} ${kind === 'ACADEMIC' ? WEEKDAYS[e.dayOfWeek ?? 0] : e.date}`,
      start: e.startMinute, end: e.endMinute, venueId: e.venueId, people: e.staff.map((s) => s.lecturerId).sort().join(','),
    }));
  }

  /** Compares this version with the one before it and keeps the result on record. */
  private async summarise(v: Awaited<ReturnType<PlansService['load']>>) {
    const prev = await this.prisma.timetableVersion.findFirst({ where: { planId: v.planId, versionNo: { lt: v.versionNo } }, orderBy: { versionNo: 'desc' }, include: { entries: { include: { offering: { include: { course: true } }, staff: true } } } });
    const d = diffSnaps(prev ? this.snaps(prev.entries as any, v.plan.kind) : [], this.snaps(v.entries, v.plan.kind));
    return { added: d.added, removed: d.removed, changed: d.changed, lines: d.lines, comparedWith: prev?.versionNo ?? null };
  }

  // ───────────── clashes ─────────────
  private async analyse(v: Awaited<ReturnType<PlansService['load']>>) {
    const offeringIds = Array.from(new Set(v.entries.map((e) => e.offeringId)));
    const [assign, targets, regs] = await Promise.all([
      this.prisma.lecturerCourseAssignment.findMany({ where: { offeringId: { in: offeringIds }, isActive: true }, include: { lecturer: true } }),
      this.prisma.offeringTarget.findMany({ where: { offeringId: { in: offeringIds } } }),
      v.plan.kind === 'EXAM' ? this.prisma.courseRegistration.findMany({ where: { offeringId: { in: offeringIds }, status: 'REGISTERED' }, select: { offeringId: true, studentId: true } }) : Promise.resolve([] as { offeringId: string; studentId: string }[]),
    ]);
    const lecturers = new Map<string, string[]>(), cohorts = new Map<string, string[]>(), students = new Map<string, Set<string>>(), names = new Map<string, string>(), staff = new Map<string, string[]>();
    assign.forEach((a) => { lecturers.set(a.offeringId, [...(lecturers.get(a.offeringId) ?? []), a.lecturerId]); names.set(a.lecturerId, `${a.lecturer.firstName} ${a.lecturer.lastName}`); });
    targets.forEach((t) => cohorts.set(t.offeringId, [...(cohorts.get(t.offeringId) ?? []), `${t.programmeId}|${t.level}`]));
    regs.forEach((r) => { if (!students.has(r.offeringId)) students.set(r.offeringId, new Set()); students.get(r.offeringId)!.add(r.studentId); });
    v.entries.forEach((e) => { staff.set(e.id, e.staff.map((s) => s.lecturerId)); e.staff.forEach((s) => names.set(s.lecturerId, `${s.lecturer.firstName} ${s.lecturer.lastName}`)); });
    const views: EntryView[] = v.entries.map((e) => ({ id: e.id, offeringId: e.offeringId, code: e.offering.course.code, dayOfWeek: e.dayOfWeek, date: e.date, start: e.startMinute, end: e.endMinute, venueId: e.venueId, venueName: e.venue?.name ?? null, venueCapacity: e.venue?.capacity ?? null, group: e.studentGroup }));
    const ctx: ConflictCtx = { lecturers, staff, cohorts, students, names };
    const ov = new Map(v.overrides.map((o) => [o.conflictKey, o]));
    const conflicts = detectConflicts(v.plan.kind, views, ctx).map((c) => ({ ...c, overridden: ov.has(c.key), overrideReason: ov.get(c.key)?.reason ?? null }));
    return { conflicts, lecturers, names };
  }

  private blockers(conflicts: { overridden: boolean; type: string }[]) { return conflicts.filter((c) => !c.overridden); }

  async addOverride(actor: AuthUser, versionId: string, conflictKey: string, reason: string, ip?: string) {
    if (!(await this.can(actor.userId, 'timetable.manage')) && !(await this.can(actor.userId, 'timetable.approve'))) throw new ForbiddenException('You do not have permission to override a clash.');
    const v = await this.load(actor.institutionId, versionId);
    if (!OPEN_FOR_OVERRIDE.includes(v.status)) throw new ConflictException('This version can no longer be changed.');
    const c = (await this.analyse(v)).conflicts.find((x) => x.key === conflictKey);
    if (!c) throw new BadRequestException('That clash no longer exists.');
    if (!c.overridable) throw new ForbiddenException('This problem cannot be overridden. Fix the entry instead.');
    await this.prisma.timetableOverride.upsert({ where: { versionId_conflictKey: { versionId, conflictKey } }, update: { reason: reason.trim(), overriddenById: actor.userId }, create: { versionId, conflictKey, reason: reason.trim(), overriddenById: actor.userId } });
    await this.logAudit(actor, 'timetable.conflict_override', v, { reason: reason.trim(), after: { clash: c.message } }, ip);
    return { ok: true };
  }

  // ───────────── plans and versions ─────────────
  async createPlan(actor: AuthUser, dto: CreatePlanDto, ip?: string) {
    const sem = await this.prisma.semester.findFirst({ where: { id: dto.semesterId, institutionId: actor.institutionId } });
    if (!sem) throw new BadRequestException('Unknown semester.');
    try {
      const plan = await this.prisma.$transaction(async (tx) => {
        const p = await tx.timetablePlan.create({ data: { institutionId: actor.institutionId, kind: dto.kind, semesterId: dto.semesterId, title: dto.title.trim(), createdById: actor.userId } });
        const v = await tx.timetableVersion.create({ data: { planId: p.id, versionNo: 1, createdById: actor.userId, note: 'Initial draft' } });
        await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'timetable.plan_create', entityType: 'TimetablePlan', entityId: p.id, after: { title: p.title, kind: p.kind, semester: sem.name }, ipAddress: ip }, tx);
        return { id: p.id, versionId: v.id };
      }, { timeout: 20000 });
      return plan;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException(`This semester already has an ${LABEL[dto.kind]} timetable. Open it instead.`);
      throw e;
    }
  }

  async listForSemester(institutionId: string, semesterId: string) {
    const plans = await this.prisma.timetablePlan.findMany({
      where: { institutionId, semesterId },
      include: { versions: { orderBy: { versionNo: 'desc' }, include: { _count: { select: { entries: true } }, corrections: { where: { status: 'OPEN' }, select: { id: true } } } } },
    });
    return plans.map((p) => {
      const latest = p.versions[0];
      const published = p.versions.find((x) => x.status === 'PUBLISHED');
      return {
        id: p.id, kind: p.kind, title: p.title, versions: p.versions.length,
        latest: latest && { id: latest.id, versionNo: latest.versionNo, status: latest.status, entries: latest._count.entries, openCorrections: latest.corrections.length },
        published: published ? { id: published.id, versionNo: published.versionNo, publishedAt: published.publishedAt } : null,
      };
    });
  }

  async planDetail(institutionId: string, planId: string) {
    const p = await this.prisma.timetablePlan.findFirst({
      where: { id: planId, institutionId },
      include: { semester: { include: { session: true } }, versions: { orderBy: { versionNo: 'desc' }, include: { _count: { select: { entries: true } }, corrections: { where: { status: 'OPEN' }, select: { id: true } } } } },
    });
    if (!p) throw new NotFoundException('Timetable not found');
    const ids = Array.from(new Set(p.versions.flatMap((v) => [v.createdById, v.submittedById, v.decidedById, v.publishedById].filter(Boolean) as string[])));
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } });
    const who = (id?: string | null) => users.find((u) => u.id === id)?.email ?? null;
    return {
      id: p.id, kind: p.kind, title: p.title, semester: `${p.semester.name}, ${p.semester.session.name}`,
      canRevise: p.versions[0] && p.versions[0].status !== 'DRAFT' && p.versions[0].status !== 'PENDING_APPROVAL',
      versions: p.versions.map((v) => ({
        id: v.id, versionNo: v.versionNo, status: v.status, note: v.note, entries: v._count.entries, openCorrections: v.corrections.length, createdAt: v.createdAt,
        createdBy: who(v.createdById), submittedBy: who(v.submittedById), submittedAt: v.submittedAt, decidedBy: who(v.decidedById), decidedAt: v.decidedAt, decisionNote: v.decisionNote,
        publishedBy: who(v.publishedById), publishedAt: v.publishedAt, reviewSentAt: v.reviewSentAt, change: v.changeSummary ? { added: (v.changeSummary as any).added, removed: (v.changeSummary as any).removed, changed: (v.changeSummary as any).changed } : null,
      })),
    };
  }

  /** Starts a new draft from the latest version. The old version stays exactly as it was. */
  async newRevision(actor: AuthUser, planId: string, ip?: string) {
    const plan = await this.prisma.timetablePlan.findFirst({ where: { id: planId, institutionId: actor.institutionId } });
    if (!plan) throw new NotFoundException('Timetable not found');
    const latest = await this.prisma.timetableVersion.findFirst({ where: { planId }, orderBy: { versionNo: 'desc' }, include: { entries: { include: { staff: true } } } });
    if (!latest) throw new BadRequestException('There is nothing to revise.');
    if (latest.status === 'DRAFT') throw new ConflictException('There is already a draft. Keep working on that one.');
    if (latest.status === 'PENDING_APPROVAL') throw new ConflictException('This version is waiting for approval. It must be approved or rejected first.');
    const created = await this.prisma.$transaction(async (tx) => {
      const nv = await tx.timetableVersion.create({ data: { planId, versionNo: latest.versionNo + 1, createdById: actor.userId, note: `Revision of version ${latest.versionNo}` } });
      for (const e of latest.entries) {
        const ne = await tx.timetableEntry.create({ data: { versionId: nv.id, offeringId: e.offeringId, dayOfWeek: e.dayOfWeek, date: e.date, startMinute: e.startMinute, endMinute: e.endMinute, venueId: e.venueId, studentGroup: e.studentGroup, notes: e.notes, sortOrder: e.sortOrder } });
        if (e.staff.length) await tx.timetableEntryStaff.createMany({ data: e.staff.map((s) => ({ entryId: ne.id, lecturerId: s.lecturerId, role: s.role })) });
      }
      await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'timetable.revision_start', entityType: 'TimetableVersion', entityId: nv.id, after: { plan: plan.title, version: nv.versionNo, from: latest.versionNo }, ipAddress: ip }, tx);
      return nv;
    }, { timeout: 30000 });
    return { id: created.id, versionNo: created.versionNo };
  }

  // ───────────── reading one version ─────────────
  private entryView(e: Awaited<ReturnType<PlansService['load']>>['entries'][number], lecturers: Map<string, string[]>, names: Map<string, string>, kind: string) {
    return {
      id: e.id, offeringId: e.offeringId, code: e.offering.course.code, title: e.offering.course.title,
      dayOfWeek: e.dayOfWeek, day: e.dayOfWeek ? WEEKDAYS[e.dayOfWeek] : null, date: e.date, start: fromMinutes(e.startMinute), end: fromMinutes(e.endMinute),
      venueId: e.venueId, venue: e.venue?.name ?? null, group: e.studentGroup, notes: e.notes,
      staff: e.staff.map((s) => ({ id: s.lecturerId, name: `${s.lecturer.firstName} ${s.lecturer.lastName}` })),
      lecturers: (lecturers.get(e.offeringId) ?? []).map((id) => names.get(id) ?? '').filter(Boolean),
    };
  }

  async versionDetail(actor: AuthUser, id: string) {
    const v = await this.load(actor.institutionId, id);
    const { conflicts, lecturers, names } = await this.analyse(v);
    const [manage, approve] = await Promise.all([this.can(actor.userId, 'timetable.manage'), this.can(actor.userId, 'timetable.approve')]);
    const isSuper = await this.gov.isSuper(actor.userId);
    const ids = [v.createdById, v.submittedById, v.decidedById, v.publishedById, v.reviewSentById].filter(Boolean) as string[];
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } });
    const who = (x?: string | null) => users.find((u) => u.id === x)?.email ?? null;
    const unresolved = this.blockers(conflicts).length;
    return {
      id: v.id, versionNo: v.versionNo, status: v.status, note: v.note,
      plan: { id: v.planId, kind: v.plan.kind, title: v.plan.title, semesterId: v.plan.semesterId, semester: `${v.plan.semester.name}, ${v.plan.semester.session.name}` },
      createdBy: who(v.createdById), createdAt: v.createdAt, reviewSentBy: who(v.reviewSentById), reviewSentAt: v.reviewSentAt,
      submittedBy: who(v.submittedById), submittedAt: v.submittedAt, decidedBy: who(v.decidedById), decidedAt: v.decidedAt, decisionNote: v.decisionNote,
      publishedBy: who(v.publishedById), publishedAt: v.publishedAt, change: v.changeSummary,
      entries: v.entries.map((e) => this.entryView(e, lecturers, names, v.plan.kind)),
      documents: v.documents.map((d) => ({ id: d.id, name: d.file.originalName, size: d.file.sizeBytes, importable: ['xlsx', 'docx'].includes(d.file.originalName.split('.').pop()!.toLowerCase()), uploadedAt: d.createdAt })),
      corrections: v.corrections.map((c) => ({ id: c.id, entryId: c.entryId, kind: c.kind, message: c.message, status: c.status, response: c.response, lecturer: `${c.lecturer.firstName} ${c.lecturer.lastName}`, createdAt: c.createdAt, respondedAt: c.respondedAt })),
      conflicts, unresolved,
      openCorrections: v.corrections.filter((c) => c.status === 'OPEN').length,
      can: {
        manage, approve,
        edit: manage && v.status === 'DRAFT',
        sendForReview: manage && v.status === 'DRAFT',
        submit: manage && (v.status === 'DRAFT' || v.status === 'REVIEW'),
        decide: approve && v.status === 'PENDING_APPROVAL' && (isSuper || v.submittedById !== actor.userId),
        publish: approve && v.status === 'APPROVED',
        override: (manage || approve) && OPEN_FOR_OVERRIDE.includes(v.status),
      },
    };
  }

  // ───────────── entries ─────────────
  private assertDraft(v: { status: string }) {
    if (v.status !== 'DRAFT') throw new ConflictException('This version is locked. Start a new revision to change it.');
  }

  private async normalise(institutionId: string, plan: { kind: string; semesterId: string }, d: Partial<EntryDto & UpdateEntryDto>, cur?: { offeringId: string; dayOfWeek: number | null; date: string | null; startMinute: number; endMinute: number; venueId: string | null; studentGroup: string | null; notes: string | null }) {
    const offeringId = d.offeringId ?? cur?.offeringId;
    const offering = offeringId ? await this.prisma.courseOffering.findFirst({ where: { id: offeringId, institutionId, semesterId: plan.semesterId }, include: { course: true } }) : null;
    if (!offering) throw new BadRequestException('That course is not offered in this semester.');
    const start = toMinutes(d.start ?? (cur ? fromMinutes(cur.startMinute) : ''));
    const end = toMinutes(d.end ?? (cur ? fromMinutes(cur.endMinute) : ''));
    if (start === null || end === null) throw new BadRequestException('Write times like 09:30.');
    if (end - start < 15) throw new BadRequestException('It must last at least 15 minutes and end after it starts.');
    let dayOfWeek: number | null = null, date: string | null = null;
    if (plan.kind === 'ACADEMIC') { dayOfWeek = d.dayOfWeek ?? cur?.dayOfWeek ?? null; if (!dayOfWeek) throw new BadRequestException('Choose a day of the week.'); }
    else { date = d.date ?? cur?.date ?? null; if (!date || !parseDate(date)) throw new BadRequestException('Write the examination date like 2026-12-05.'); }
    const venueId = d.clearVenue ? null : d.venueId ?? cur?.venueId ?? null;
    if (venueId && !(await this.prisma.venue.findFirst({ where: { id: venueId, institutionId, isActive: true } }))) throw new BadRequestException('Unknown venue.');
    if (d.staffIds?.length) {
      const n = await this.prisma.lecturer.count({ where: { id: { in: d.staffIds }, institutionId } });
      if (n !== new Set(d.staffIds).size) throw new BadRequestException('Unknown lecturer in the supervisors.');
    }
    return { offeringId: offering.id, code: offering.course.code, dayOfWeek, date, start, end, venueId, studentGroup: d.studentGroup !== undefined ? d.studentGroup.trim() || null : cur?.studentGroup ?? null, notes: d.notes !== undefined ? d.notes.trim() || null : cur?.notes ?? null, staffIds: d.staffIds ? Array.from(new Set(d.staffIds)) : undefined };
  }

  async addEntry(actor: AuthUser, versionId: string, dto: EntryDto, ip?: string) {
    const v = await this.load(actor.institutionId, versionId);
    this.assertDraft(v);
    const n = await this.normalise(actor.institutionId, v.plan, dto);
    const e = await this.prisma.$transaction(async (tx) => {
      const created = await tx.timetableEntry.create({ data: { versionId, offeringId: n.offeringId, dayOfWeek: n.dayOfWeek, date: n.date, startMinute: n.start, endMinute: n.end, venueId: n.venueId, studentGroup: n.studentGroup, notes: n.notes, sortOrder: v.entries.length } });
      if (n.staffIds?.length) await tx.timetableEntryStaff.createMany({ data: n.staffIds.map((lecturerId) => ({ entryId: created.id, lecturerId })) });
      return created;
    });
    await this.logAudit(actor, 'timetable.entry_add', v, { after: { course: n.code } }, ip);
    return { id: e.id };
  }

  private async entryWithVersion(actor: AuthUser, entryId: string) {
    const e = await this.prisma.timetableEntry.findUnique({ where: { id: entryId } });
    if (!e) throw new NotFoundException('Entry not found');
    const v = await this.load(actor.institutionId, e.versionId);
    return { e, v };
  }

  async updateEntry(actor: AuthUser, entryId: string, dto: UpdateEntryDto, ip?: string) {
    const { e, v } = await this.entryWithVersion(actor, entryId);
    this.assertDraft(v);
    const n = await this.normalise(actor.institutionId, v.plan, dto, e);
    await this.prisma.$transaction(async (tx) => {
      await tx.timetableEntry.update({ where: { id: entryId }, data: { offeringId: n.offeringId, dayOfWeek: n.dayOfWeek, date: n.date, startMinute: n.start, endMinute: n.end, venueId: n.venueId, studentGroup: n.studentGroup, notes: n.notes } });
      if (n.staffIds) {
        await tx.timetableEntryStaff.deleteMany({ where: { entryId } });
        if (n.staffIds.length) await tx.timetableEntryStaff.createMany({ data: n.staffIds.map((lecturerId) => ({ entryId, lecturerId })) });
      }
    });
    await this.logAudit(actor, 'timetable.entry_edit', v, { after: { course: n.code } }, ip);
    return { ok: true };
  }

  async deleteEntry(actor: AuthUser, entryId: string, ip?: string) {
    const { e, v } = await this.entryWithVersion(actor, entryId);
    this.assertDraft(v);
    await this.prisma.timetableEntry.delete({ where: { id: entryId } });
    await this.logAudit(actor, 'timetable.entry_remove', v, { after: { offeringId: e.offeringId } }, ip);
    return { ok: true };
  }

  /** Copies today's live weekly classes into this draft, as a starting point. */
  async importLive(actor: AuthUser, versionId: string, ip?: string) {
    const v = await this.load(actor.institutionId, versionId);
    this.assertDraft(v);
    if (v.plan.kind !== 'ACADEMIC') throw new BadRequestException('Only an academic timetable has a live weekly timetable to copy.');
    const slots = await this.prisma.timetableSlot.findMany({ where: { institutionId: actor.institutionId, isActive: true, offering: { semesterId: v.plan.semesterId } } });
    await this.prisma.$transaction(async (tx) => {
      await tx.timetableEntry.deleteMany({ where: { versionId } });
      if (slots.length) await tx.timetableEntry.createMany({ data: slots.map((s, i) => ({ versionId, offeringId: s.offeringId, dayOfWeek: s.dayOfWeek, startMinute: s.startMinute, endMinute: s.endMinute, venueId: s.venueId, studentGroup: s.classGroup, sortOrder: i })) });
    });
    await this.logAudit(actor, 'timetable.import_live', v, { after: { classes: slots.length } }, ip);
    return { imported: slots.length };
  }

  // ───────────── documents and import ─────────────
  async addDocument(actor: AuthUser, versionId: string, file: UploadedFileLike | undefined, ip?: string) {
    const v = await this.load(actor.institutionId, versionId);
    this.assertDraft(v);
    const ext = (file?.originalname ?? '').split('.').pop()?.toLowerCase() ?? '';
    if (!DOC_EXT.includes(ext)) throw new BadRequestException('Upload an Excel (.xlsx or .xls), Word (.docx) or PDF file.');
    const stored = await this.files.save(actor.institutionId, actor.userId, `timetables/${versionId}`, file);
    const d = await this.prisma.timetableDocument.create({ data: { versionId, fileId: stored.id, uploadedById: actor.userId } });
    await this.logAudit(actor, 'timetable.document_upload', v, { after: { file: stored.originalName, sha256: stored.sha256 } }, ip);
    return { id: d.id, name: stored.originalName, importable: ['xlsx', 'docx'].includes(ext) };
  }

  /** Reads an uploaded file and shows what it found, without saving anything. */
  async previewImport(actor: AuthUser, documentId: string) {
    const doc = await this.prisma.timetableDocument.findUnique({ where: { id: documentId }, include: { file: true } });
    if (!doc) throw new NotFoundException('Document not found');
    const v = await this.load(actor.institutionId, doc.versionId);
    this.assertDraft(v);
    const ext = doc.file.originalName.split('.').pop()!.toLowerCase();
    if (ext === 'pdf') throw new BadRequestException('A PDF can be kept and shared, but its contents cannot be read automatically. Add the classes by hand, or upload an Excel version.');
    if (ext === 'xls') throw new BadRequestException('Old .xls files cannot be read automatically. Open it in Excel, choose Save As, pick .xlsx, and upload that file. The original is kept.');
    let grid: unknown[][];
    try {
      const buf = await this.files.readBuffer(doc.file.key);
      grid = ext === 'xlsx' ? await gridFromXlsx(buf) : await gridFromDocx(buf);
    } catch { throw new BadRequestException('That file could not be opened. It may be damaged or password protected.'); }
    const m = mapGrid(grid, v.plan.kind);
    if (m.headerRow < 0 || m.missing.length) {
      throw new BadRequestException(`Could not find the table. Needed: ${m.missing.join('; ')}. The first row of the table should have headings like Course Code, ${v.plan.kind === 'EXAM' ? 'Date' : 'Day'}, Time, Venue.`);
    }
    const offerings = await this.prisma.courseOffering.findMany({ where: { institutionId: actor.institutionId, semesterId: v.plan.semesterId }, include: { course: true } });
    const byCode = new Map(offerings.map((o) => [o.course.code.toLowerCase(), o]));
    const venues = await this.prisma.venue.findMany({ where: { institutionId: actor.institutionId, isActive: true } });
    const byVenue = new Map(venues.map((x) => [x.name.toLowerCase(), x]));
    const lecturers = await this.prisma.lecturer.findMany({ where: { institutionId: actor.institutionId } });
    const rows = m.rows.map((r) => {
      const problems = [...r.problems];
      const off = byCode.get(r.code.toLowerCase());
      if (!off) problems.push(`"${r.code}" is not offered in this semester.`);
      const venue = r.venue ? byVenue.get(r.venue.toLowerCase()) : undefined;
      if (r.venue && !venue) problems.push(`Unknown venue "${r.venue}". Add it under Venues, or choose another.`);
      const staffIds: string[] = [];
      r.staff.forEach((name) => {
        const n = name.toLowerCase();
        const hit = lecturers.find((l) => `${l.firstName} ${l.lastName}`.toLowerCase() === n || `${l.lastName} ${l.firstName}`.toLowerCase() === n || (l.staffNumber ?? '').toLowerCase() === n);
        if (hit) staffIds.push(hit.id); else if (v.plan.kind === 'EXAM') problems.push(`Could not match the person "${name}".`);
      });
      return {
        rowNumber: r.rowNumber, code: r.code, dayOfWeek: r.dayOfWeek, date: r.date,
        start: r.start !== null ? fromMinutes(r.start) : '', end: r.end !== null ? fromMinutes(r.end) : '',
        venueId: venue?.id ?? null, venueName: r.venue, studentGroup: r.group, staffIds: Array.from(new Set(staffIds)), title: off?.course.title ?? null, problems,
      };
    });
    return { documentId, fileName: doc.file.originalName, kind: v.plan.kind, rows, readyRows: rows.filter((r) => !r.problems.length).length };
  }

  async commitImport(actor: AuthUser, versionId: string, rows: ImportRowDto[], replace: boolean, ip?: string) {
    const v = await this.load(actor.institutionId, versionId);
    this.assertDraft(v);
    const offerings = await this.prisma.courseOffering.findMany({ where: { institutionId: actor.institutionId, semesterId: v.plan.semesterId }, include: { course: true } });
    const byCode = new Map(offerings.map((o) => [o.course.code.toLowerCase(), o.id]));
    const errors: string[] = [];
    const prepared: Awaited<ReturnType<PlansService['normalise']>>[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      try {
        const offeringId = byCode.get(r.code.trim().toLowerCase());
        if (!offeringId) throw new BadRequestException(`"${r.code}" is not offered in this semester.`);
        prepared.push(await this.normalise(actor.institutionId, v.plan, { offeringId, dayOfWeek: r.dayOfWeek, date: r.date, start: r.start, end: r.end, venueId: r.venueId, studentGroup: r.studentGroup, staffIds: r.staffIds }));
      } catch (e: any) { errors.push(`Row ${i + 1} (${r.code}): ${e.message}`); }
    }
    if (errors.length) throw new BadRequestException(errors.slice(0, 8).join('\n'));
    await this.prisma.$transaction(async (tx) => {
      if (replace) await tx.timetableEntry.deleteMany({ where: { versionId } });
      for (const n of prepared) {
        const e = await tx.timetableEntry.create({ data: { versionId, offeringId: n.offeringId, dayOfWeek: n.dayOfWeek, date: n.date, startMinute: n.start, endMinute: n.end, venueId: n.venueId, studentGroup: n.studentGroup, notes: n.notes } });
        if (n.staffIds?.length) await tx.timetableEntryStaff.createMany({ data: n.staffIds.map((lecturerId) => ({ entryId: e.id, lecturerId })) });
      }
    }, { timeout: 60000 });
    await this.logAudit(actor, 'timetable.import_commit', v, { after: { rows: prepared.length, replaced: replace } }, ip);
    return { saved: prepared.length };
  }

  documentLink(actor: AuthUser, documentId: string, baseUrl: string) {
    return this.prisma.timetableDocument.findUnique({ where: { id: documentId }, include: { file: true, version: { include: { plan: true } } } }).then((d) => {
      if (!d || d.version.plan.institutionId !== actor.institutionId) throw new NotFoundException('Document not found');
      return { url: this.files.link(baseUrl, d.file), name: d.file.originalName };
    });
  }

  // ───────────── the workflow ─────────────
  async sendForReview(actor: AuthUser, id: string, ip?: string) {
    const v = await this.load(actor.institutionId, id);
    this.assertDraft(v);
    if (!v.entries.length) throw new BadRequestException('Add at least one entry before sending it to lecturers.');
    const summary = await this.summarise(v);
    await this.prisma.timetableVersion.update({ where: { id }, data: { status: 'REVIEW', reviewSentById: actor.userId, reviewSentAt: new Date(), changeSummary: summary as any } });
    await this.logAudit(actor, 'timetable.send_for_review', v, {}, ip);
    await this.tell(actor.institutionId, await this.lecturerUserIds(v), `Draft ${LABEL[v.plan.kind]} timetable ready for review`, `${v.plan.title}, version ${v.versionNo}. Download it, check your courses, and report any correction or clash.`);
    return { ok: true };
  }

  async submit(actor: AuthUser, id: string, note: string | undefined, ip?: string) {
    const v = await this.load(actor.institutionId, id);
    if (v.status !== 'DRAFT' && v.status !== 'REVIEW') throw new ConflictException('Only a draft or a version under lecturer review can be submitted.');
    if (!v.entries.length) throw new BadRequestException('There is nothing in this timetable yet.');
    const open = v.corrections.filter((c) => c.status === 'OPEN').length;
    if (open) throw new BadRequestException(`${open} correction request(s) from lecturers still need a response.`);
    const left = this.blockers((await this.analyse(v)).conflicts);
    if (left.length) throw new BadRequestException(`${left.length} clash(es) are not resolved. Fix them, or record an override with a reason.`);
    const data: Prisma.TimetableVersionUpdateInput = { status: 'PENDING_APPROVAL', submittedById: actor.userId, submittedAt: new Date(), ...(note?.trim() ? { note: note.trim() } : {}) };
    if (v.status === 'DRAFT') data.changeSummary = (await this.summarise(v)) as any;
    await this.prisma.timetableVersion.update({ where: { id }, data });
    await this.logAudit(actor, 'timetable.submit_for_approval', v, { reason: note }, ip);
    await this.tell(actor.institutionId, (await this.adminIds(actor.institutionId, 'timetable.approve')).filter((x) => x !== actor.userId), `${LABEL[v.plan.kind][0].toUpperCase()}${LABEL[v.plan.kind].slice(1)} timetable waiting for approval`, `${v.plan.title}, version ${v.versionNo}, was submitted for final approval.`);
    return { ok: true };
  }

  async decide(actor: AuthUser, id: string, approve: boolean, note: string | undefined, publish: boolean, ip?: string) {
    const v = await this.load(actor.institutionId, id);
    if (v.status !== 'PENDING_APPROVAL') throw new ConflictException('This version is not waiting for approval.');
    if (v.submittedById === actor.userId && !(await this.gov.isSuper(actor.userId))) throw new ForbiddenException('The person who submitted a timetable cannot approve it.');
    if (!approve && !note?.trim()) throw new BadRequestException('Say why it is being rejected, so it can be corrected.');
    if (approve) {
      const left = this.blockers((await this.analyse(v)).conflicts);
      if (left.length) throw new BadRequestException(`${left.length} clash(es) are not resolved. Record an override with a reason, or send it back.`);
    }
    await this.prisma.timetableVersion.update({ where: { id }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: actor.userId, decidedAt: new Date(), decisionNote: note?.trim() || null } });
    await this.logAudit(actor, approve ? 'timetable.approve' : 'timetable.reject', v, { reason: note, approvedById: approve ? actor.userId : undefined }, ip);
    const managers = await this.adminIds(actor.institutionId, 'timetable.manage');
    await this.tell(actor.institutionId, Array.from(new Set([...(v.submittedById ? [v.submittedById] : []), ...managers])).filter((x) => x !== actor.userId), `${LABEL[v.plan.kind][0].toUpperCase()}${LABEL[v.plan.kind].slice(1)} timetable ${approve ? 'approved' : 'rejected'}`, `${v.plan.title}, version ${v.versionNo}.${note?.trim() ? ` ${note.trim()}` : ''}`);
    if (approve && publish) return this.publish(actor, id, ip);
    return { status: approve ? 'APPROVED' : 'REJECTED' };
  }

  async publish(actor: AuthUser, id: string, ip?: string) {
    const v = await this.load(actor.institutionId, id);
    if (v.status !== 'APPROVED') throw new ConflictException('Only an approved version can be published.');
    const previous = await this.prisma.timetableVersion.findFirst({ where: { planId: v.planId, status: 'PUBLISHED' } });
    await this.prisma.$transaction(async (tx) => {
      if (previous) await tx.timetableVersion.update({ where: { id: previous.id }, data: { status: 'SUPERSEDED' } }); // kept for the record
      await tx.timetableVersion.update({ where: { id }, data: { status: 'PUBLISHED', publishedById: actor.userId, publishedAt: new Date() } });
      if (v.plan.kind === 'ACADEMIC') await this.syncLive(tx, v);
    }, { timeout: 60000 });
    await this.logAudit(actor, 'timetable.publish', v, { approvedById: v.decidedById ?? undefined, after: { replaced: previous?.versionNo ?? null } }, ip);
    const sum = v.changeSummary as any;
    const revised = !!previous;
    const title = `Official ${LABEL[v.plan.kind]} timetable ${revised ? 'revised' : 'published'}`;
    const body = `${v.plan.title}, version ${v.versionNo}.${revised && sum ? ` ${sum.added} added, ${sum.changed} changed, ${sum.removed} removed.` : ''} Open Timetable to see it.`;
    await this.tell(actor.institutionId, [...(await this.lecturerUserIds(v)), ...(await this.studentUserIds(v))], title, body);
    return { status: 'PUBLISHED' };
  }

  /** Makes the live weekly timetable match the published plan. Classes that did not change keep their one-off cancellations and moves. */
  private async syncLive(tx: Prisma.TransactionClient, v: Awaited<ReturnType<PlansService['load']>>) {
    const existing = await tx.timetableSlot.findMany({ where: { isActive: true, offering: { semesterId: v.plan.semesterId } } });
    const key = (o: { offeringId: string; dayOfWeek: number; startMinute: number; endMinute: number; venueId: string | null; classGroup: string | null }) => `${o.offeringId}|${o.dayOfWeek}|${o.startMinute}|${o.endMinute}|${o.venueId ?? ''}|${o.classGroup ?? ''}`;
    const have = new Map(existing.map((s) => [key(s), s]));
    const wanted = new Set<string>();
    for (const e of v.entries) {
      if (e.dayOfWeek === null) continue;
      const k = key({ offeringId: e.offeringId, dayOfWeek: e.dayOfWeek, startMinute: e.startMinute, endMinute: e.endMinute, venueId: e.venueId, classGroup: e.studentGroup });
      if (wanted.has(k)) continue;
      wanted.add(k);
      if (!have.has(k)) await tx.timetableSlot.create({ data: { institutionId: v.plan.institutionId, offeringId: e.offeringId, dayOfWeek: e.dayOfWeek, startMinute: e.startMinute, endMinute: e.endMinute, venueId: e.venueId, classGroup: e.studentGroup } });
    }
    for (const [k, s] of have) if (!wanted.has(k)) await tx.timetableSlot.update({ where: { id: s.id }, data: { isActive: false } });
  }

  // ───────────── corrections ─────────────
  private async lecturerOf(userId: string) {
    const l = await this.prisma.lecturer.findUnique({ where: { userId } });
    if (!l) throw new ForbiddenException('Lecturer profile not found');
    return l;
  }

  async submitCorrection(userId: string, versionId: string, dto: CorrectionDto, ip?: string) {
    const lec = await this.lecturerOf(userId);
    const v = await this.load(lec.institutionId, versionId);
    if (v.status !== 'REVIEW' && v.status !== 'PUBLISHED') throw new ConflictException('Corrections can be sent while a timetable is under review, or after it is published.');
    if (dto.entryId && !v.entries.some((e) => e.id === dto.entryId)) throw new BadRequestException('That entry is not in this timetable.');
    const c = await this.prisma.timetableCorrection.create({ data: { versionId, lecturerId: lec.id, entryId: dto.entryId, kind: dto.kind as CorrectionKind, message: dto.message.trim() } });
    await this.audit.log({ institutionId: lec.institutionId, actorUserId: userId, action: 'timetable.correction_request', entityType: 'TimetableCorrection', entityId: c.id, after: { plan: v.plan.title, version: v.versionNo, kind: dto.kind }, reason: dto.message.trim(), ipAddress: ip });
    await this.tell(lec.institutionId, await this.adminIds(lec.institutionId, 'timetable.manage'), `Timetable ${dto.kind === 'CONFLICT' ? 'clash reported' : 'correction requested'}`, `${lec.firstName} ${lec.lastName} on ${v.plan.title}, version ${v.versionNo}: ${dto.message.trim().slice(0, 200)}`);
    return { id: c.id };
  }

  async respond(actor: AuthUser, id: string, status: 'ADDRESSED' | 'DECLINED', response: string, ip?: string) {
    const c = await this.prisma.timetableCorrection.findUnique({ where: { id }, include: { version: { include: { plan: true } }, lecturer: true } });
    if (!c || c.version.plan.institutionId !== actor.institutionId) throw new NotFoundException('Request not found');
    if (c.status !== 'OPEN') throw new ConflictException('This request already has a response.');
    await this.prisma.timetableCorrection.update({ where: { id }, data: { status, response: response.trim(), respondedById: actor.userId, respondedAt: new Date() } });
    await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'timetable.correction_response', entityType: 'TimetableCorrection', entityId: id, after: { status, plan: c.version.plan.title }, reason: response.trim(), ipAddress: ip });
    await this.tell(actor.institutionId, [c.lecturer.userId], 'Reply to your timetable request', `${c.version.plan.title}, version ${c.version.versionNo}: ${status === 'ADDRESSED' ? 'addressed' : 'declined'}. ${response.trim().slice(0, 200)}`);
    return { ok: true };
  }

  // ───────────── lecturers and students ─────────────
  private async visibleToLecturer(userId: string, versionId: string) {
    const lec = await this.lecturerOf(userId);
    const v = await this.load(lec.institutionId, versionId);
    if (v.status !== 'REVIEW' && v.status !== 'PUBLISHED') throw new ForbiddenException('This timetable is not available to lecturers.');
    const mine = await this.prisma.lecturerCourseAssignment.findMany({ where: { lecturerId: lec.id, isActive: true }, select: { offeringId: true } });
    const mineSet = new Set(mine.map((m) => m.offeringId));
    const involved = v.entries.some((e) => mineSet.has(e.offeringId) || e.staff.some((s) => s.lecturerId === lec.id));
    if (!involved) throw new ForbiddenException('You have no part in this timetable.');
    return { lec, v, mineSet };
  }

  async lecturerList(userId: string) {
    const lec = await this.lecturerOf(userId);
    const mine = (await this.prisma.lecturerCourseAssignment.findMany({ where: { lecturerId: lec.id, isActive: true }, select: { offeringId: true } })).map((m) => m.offeringId);
    const rows = await this.prisma.timetableVersion.findMany({
      where: { status: { in: ['REVIEW', 'PUBLISHED'] }, plan: { institutionId: lec.institutionId }, entries: { some: { OR: [{ offeringId: { in: mine } }, { staff: { some: { lecturerId: lec.id } } }] } } },
      orderBy: [{ publishedAt: 'desc' }, { createdAt: 'desc' }], include: { plan: { include: { semester: true } }, entries: { include: { staff: true } }, corrections: { where: { lecturerId: lec.id } } },
    });
    return rows.map((v) => ({
      id: v.id, title: v.plan.title, kind: v.plan.kind, versionNo: v.versionNo, status: v.status, semester: v.plan.semester.name, at: v.publishedAt ?? v.reviewSentAt,
      myEntries: v.entries.filter((e) => mine.includes(e.offeringId) || e.staff.some((s) => s.lecturerId === lec.id)).length, myRequests: v.corrections.length,
      answered: v.corrections.filter((c) => c.status !== 'OPEN').length,
    }));
  }

  async lecturerVersion(userId: string, versionId: string) {
    const { lec, v, mineSet } = await this.visibleToLecturer(userId, versionId);
    const { lecturers, names } = await this.analyse(v);
    return {
      id: v.id, versionNo: v.versionNo, status: v.status, plan: { title: v.plan.title, kind: v.plan.kind, semester: v.plan.semester.name }, change: v.changeSummary,
      acceptsRequests: v.status === 'REVIEW' || v.status === 'PUBLISHED',
      entries: v.entries.map((e) => ({ ...this.entryView(e, lecturers, names, v.plan.kind), mine: mineSet.has(e.offeringId) || e.staff.some((s) => s.lecturerId === lec.id) })),
      requests: v.corrections.filter((c) => c.lecturerId === lec.id).map((c) => ({ id: c.id, entryId: c.entryId, kind: c.kind, message: c.message, status: c.status, response: c.response, createdAt: c.createdAt })),
    };
  }

  async studentList(userId: string) {
    const st = await this.prisma.student.findUnique({ where: { userId } });
    if (!st) throw new ForbiddenException('Student profile not found');
    const offs = (await this.prisma.courseRegistration.findMany({ where: { studentId: st.id, status: 'REGISTERED' }, select: { offeringId: true } })).map((r) => r.offeringId);
    const rows = await this.prisma.timetableVersion.findMany({
      where: { status: 'PUBLISHED', plan: { institutionId: st.institutionId }, entries: { some: { offeringId: { in: offs } } } },
      include: { plan: { include: { semester: true } }, entries: { where: { offeringId: { in: offs } }, orderBy: [{ dayOfWeek: 'asc' }, { date: 'asc' }, { startMinute: 'asc' }], include: { offering: { include: { course: true } }, venue: true, staff: { include: { lecturer: true } } } } },
    });
    return rows.map((v) => ({
      id: v.id, title: v.plan.title, kind: v.plan.kind, versionNo: v.versionNo, semester: v.plan.semester.name, publishedAt: v.publishedAt,
      entries: v.entries.map((e) => ({ id: e.id, code: e.offering.course.code, title: e.offering.course.title, day: e.dayOfWeek ? WEEKDAYS[e.dayOfWeek] : null, date: e.date, start: fromMinutes(e.startMinute), end: fromMinutes(e.endMinute), venue: e.venue?.name ?? null, group: e.studentGroup, staff: e.staff.map((s) => `${s.lecturer.firstName} ${s.lecturer.lastName}`) })),
    }));
  }

  // ───────────── downloads ─────────────
  /** A short-lived link. The token is the credential, so who may have one is decided here. */
  async downloadLink(actor: AuthUser, versionId: string, format: 'pdf' | 'xlsx', baseUrl: string) {
    let scope: 'all' | 'me' = 'all';
    if (actor.role === 'LECTURER') await this.visibleToLecturer(actor.userId, versionId);
    else if (actor.role === 'STUDENT') {
      const v = await this.load(actor.institutionId, versionId);
      if (v.status !== 'PUBLISHED') throw new ForbiddenException('This timetable has not been published.');
      const ids = await this.studentOfferings(actor.userId);
      if (!v.entries.some((e) => ids.includes(e.offeringId))) throw new ForbiddenException('This timetable does not include your courses.');
      scope = 'me';
    } else await this.load(actor.institutionId, versionId);
    return { url: `${baseUrl}/timetable-files/${signLink({ k: 'tt', v: versionId, f: format, s: scope, u: actor.userId, i: actor.institutionId }, 900)}` };
  }

  private async studentOfferings(userId: string) {
    const st = await this.prisma.student.findUnique({ where: { userId } });
    if (!st) return [];
    return (await this.prisma.courseRegistration.findMany({ where: { studentId: st.id, status: 'REGISTERED' }, select: { offeringId: true } })).map((r) => r.offeringId);
  }

  async exportFile(p: { v: string; f: 'pdf' | 'xlsx'; s: 'all' | 'me'; u: string; i: string }) {
    const v = await this.load(p.i, p.v);
    const only = p.s === 'me' ? new Set(await this.studentOfferings(p.u)) : null;
    const { lecturers, names } = await this.analyse(v);
    const exam = v.plan.kind === 'EXAM';
    const entries = v.entries.filter((e) => !only || only.has(e.offeringId))
      .sort((a, b) => (exam ? (a.date ?? '').localeCompare(b.date ?? '') : (a.dayOfWeek ?? 0) - (b.dayOfWeek ?? 0)) || a.startMinute - b.startMinute);
    const columns: Column[] = [
      { label: 'Course Code', width: 1.3 }, { label: exam ? 'Date' : 'Day', width: 1.4 }, { label: 'Time', width: 1.4 }, { label: 'Title', width: 3 },
      { label: 'Venue', width: 1.8 }, { label: 'Group', width: 1.1 }, { label: exam ? 'Invigilators' : 'Lecturers', width: 2.6 },
    ];
    const rows = entries.map((e) => [
      e.offering.course.code, exam ? e.date ?? '' : WEEKDAYS[e.dayOfWeek ?? 0], `${fromMinutes(e.startMinute)}-${fromMinutes(e.endMinute)}`, e.offering.course.title, e.venue?.name ?? '', e.studentGroup ?? '',
      exam ? e.staff.map((s) => `${s.lecturer.firstName} ${s.lecturer.lastName}`).join(', ') : Array.from(new Set([...(lecturers.get(e.offeringId) ?? []).map((id) => names.get(id) ?? ''), ...e.staff.map((s) => `${s.lecturer.firstName} ${s.lecturer.lastName}`)])).filter(Boolean).join(', '),
    ]);
    const official = v.status === 'PUBLISHED';
    const meta = {
      title: `${v.plan.title}`, subtitle: `${exam ? 'Examination' : 'Academic'} timetable  |  ${v.plan.semester.name}, ${v.plan.semester.session.name}  |  Version ${v.versionNo}${official ? '' : ' (draft)'}`, official,
      about: [`Version ${v.versionNo}`, official && v.publishedAt ? `Published ${v.publishedAt.toISOString().slice(0, 10)}` : `Status ${v.status}`, `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`],
    };
    const safe = v.plan.title.replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 60) || 'timetable';
    const name = `${safe}-v${v.versionNo}${official ? '' : '-DRAFT'}`;
    return p.f === 'pdf'
      ? { buffer: await buildPdf(meta, columns, rows), mime: 'application/pdf', filename: `${name}.pdf` }
      : { buffer: await buildXlsx(meta, columns, rows), mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename: `${name}.xlsx` };
  }
}
