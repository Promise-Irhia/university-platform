import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { AuthUser } from '../../common/auth-user';
import { signLink } from '../../common/signed-link';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { GovernanceService } from '../governance/governance.service';
import { NotificationsService } from '../notifications/notifications.service';
import { AmendDto, RulesDto, ScaleDto, ScoreDto } from './results.dto';
import { Band, checkScore, checkSplit, CourseResult, gpa, gradeFor, latestAttempts, standingFor, totalOf, validateBands } from './grading.util';
import { buildTranscript } from './transcript';
import { createHash } from 'crypto';
import { buildXlsx } from '../timetable-plans/plans-io';
import { gridFromXlsx } from '../timetable-plans/plans-io';
import { mapScoreGrid, normId, parseCsv } from './score-import';

type Sheet = NonNullable<Awaited<ReturnType<ResultsService['loadSheet']>>>;
const EDITABLE = ['DRAFT', 'RETURNED'];

@Injectable()
export class ResultsService implements OnModuleInit {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotificationsService, private gov: GovernanceService) {}

  /** Tells the approval system how to carry out an approved amendment. */
  onModuleInit() { this.gov.register('RESULT_AMENDMENT', (actor, p) => this.amend(actor, p.entryId, p.data)); }

  // ───────────── settings ─────────────
  private async rules(institutionId: string) {
    const i = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { settings: true } });
    const g = ((i?.settings as any)?.grading) ?? {};
    return { caMax: (g.caMax ?? null) as number | null, examMax: (g.examMax ?? null) as number | null, probationBelow: (g.probationBelow ?? null) as number | null, withdrawalBelow: (g.withdrawalBelow ?? null) as number | null };
  }
  private activeScale(institutionId: string) {
    return this.prisma.gradingScale.findFirst({ where: { institutionId, isActive: true }, orderBy: { createdAt: 'desc' }, include: { bands: true } });
  }
  private bandsOf = (s: { bands: { grade: string; minScore: number; points: number; isPass: boolean }[] }): Band[] => s.bands.map((b) => ({ grade: b.grade, minScore: b.minScore, points: b.points, isPass: b.isPass }));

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
  private tell(institutionId: string, userIds: string[], title: string, body: string) {
    return userIds.length ? this.notify.notifyUsers(institutionId, userIds, { type: 'RESULT', title, body }).catch(() => undefined) : Promise.resolve();
  }

  async getGrading(institutionId: string) {
    const [scale, rules] = await Promise.all([this.activeScale(institutionId), this.rules(institutionId)]);
    return { scale: scale && { id: scale.id, name: scale.name, bands: this.bandsOf(scale).sort((a, b) => b.minScore - a.minScore) }, rules };
  }

  async putScale(actor: AuthUser, dto: ScaleDto, ip?: string) {
    const bands = dto.bands.map((b) => ({ grade: b.grade.trim().toUpperCase(), minScore: b.minScore, points: b.points, isPass: b.isPass }));
    const problem = validateBands(bands);
    if (problem) throw new BadRequestException(problem);
    const old = await this.activeScale(actor.institutionId);
    const created = await this.prisma.$transaction(async (tx) => {
      await tx.gradingScale.updateMany({ where: { institutionId: actor.institutionId, isActive: true }, data: { isActive: false } });
      const s = await tx.gradingScale.create({ data: { institutionId: actor.institutionId, name: dto.name.trim(), createdById: actor.userId, bands: { create: bands } } });
      await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'grading.scale_change', entityType: 'GradingScale', entityId: s.id, before: old && { name: old.name, bands: this.bandsOf(old) }, after: { name: s.name, bands }, ipAddress: ip }, tx);
      return s;
    }, { timeout: 20000 });
    return { id: created.id };
  }

  async putRules(actor: AuthUser, dto: RulesDto, ip?: string) {
    const bad = checkSplit(dto.caMax, dto.examMax);
    if (bad) throw new BadRequestException(bad);
    const p = dto.probationBelow ?? null, w = dto.withdrawalBelow ?? null;
    if (p !== null && w !== null && w > p) throw new BadRequestException('The withdrawal-review cut-off cannot be higher than the probation cut-off.');
    const inst = await this.prisma.institution.findUnique({ where: { id: actor.institutionId }, select: { settings: true } });
    const settings: any = { ...((inst?.settings as any) ?? {}) };
    const before = settings.grading ?? null;
    settings.grading = { caMax: dto.caMax, examMax: dto.examMax, probationBelow: p, withdrawalBelow: w };
    await this.prisma.institution.update({ where: { id: actor.institutionId }, data: { settings } });
    await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'grading.rules_change', entityType: 'Institution', entityId: actor.institutionId, before, after: settings.grading, ipAddress: ip });
    return { ok: true };
  }

  // ───────────── loading and showing a sheet ─────────────
  private loadSheet(institutionId: string, id: string) {
    return this.prisma.resultSheet.findFirst({
      where: { id, institutionId },
      include: {
        offering: { include: { course: true, semester: { include: { session: true } } } }, scale: { include: { bands: true } },
        entries: { include: { student: true }, orderBy: { student: { lastName: 'asc' } } }, amendments: { orderBy: { createdAt: 'desc' }, include: { entry: { include: { student: true } } } },
      },
    });
  }
  private async mustSheet(institutionId: string, id: string) {
    const s = await this.loadSheet(institutionId, id);
    if (!s) throw new NotFoundException('Result sheet not found');
    return s;
  }

  private map(s: Sheet) {
    const bands = this.bandsOf(s.scale).sort((a, b) => b.minScore - a.minScore);
    const done = s.entries.filter((e) => e.total !== null);
    const dist: Record<string, number> = {};
    done.forEach((e) => { dist[e.grade!] = (dist[e.grade!] ?? 0) + 1; });
    return {
      id: s.id, status: s.status, returnNote: s.returnNote, reviewNote: s.reviewNote, caMax: s.caMax, examMax: s.examMax,
      course: { code: s.offering.course.code, title: s.offering.course.title, credits: s.offering.course.credits },
      semester: `${s.offering.semester.name}, ${s.offering.semester.session.name}`, offeringId: s.offeringId, bands,
      submittedAt: s.submittedAt, reviewedAt: s.reviewedAt, approvedAt: s.approvedAt, publishedAt: s.publishedAt,
      entries: s.entries.map((e) => ({ id: e.id, studentId: e.studentId, name: `${e.student.lastName} ${e.student.firstName}`, universityId: e.student.universityId, matricNumber: e.student.matricNumber, ca: e.ca, exam: e.exam, total: e.total, grade: e.grade, points: e.points, isPass: e.isPass })),
      stats: { count: s.entries.length, complete: done.length, passed: done.filter((e) => e.isPass).length, failed: done.filter((e) => e.isPass === false).length, average: done.length ? Math.round((done.reduce((n, e) => n + (e.total ?? 0), 0) / done.length) * 10) / 10 : null, distribution: dist },
    };
  }

  private async syncEntries(sheetId: string, offeringId: string) {
    const [regs, have] = await Promise.all([
      this.prisma.courseRegistration.findMany({ where: { offeringId, status: 'REGISTERED' }, select: { studentId: true } }),
      this.prisma.resultEntry.findMany({ where: { sheetId }, select: { studentId: true } }),
    ]);
    const owned = new Set(have.map((h) => h.studentId));
    const missing = regs.filter((r) => !owned.has(r.studentId));
    if (missing.length) await this.prisma.resultEntry.createMany({ data: missing.map((m) => ({ sheetId, studentId: m.studentId })), skipDuplicates: true });
  }

  // ───────────── lecturers ─────────────
  private async lecturerOf(userId: string) {
    const l = await this.prisma.lecturer.findUnique({ where: { userId } });
    if (!l) throw new ForbiddenException('Lecturer profile not found');
    return l;
  }
  private async assertTeaches(lecturerId: string, offeringId: string) {
    if (!(await this.prisma.lecturerCourseAssignment.findFirst({ where: { lecturerId, offeringId, isActive: true } }))) throw new ForbiddenException('You are not assigned to this course.');
  }

  async lecturerCourses(userId: string) {
    const l = await this.lecturerOf(userId);
    const asg = await this.prisma.lecturerCourseAssignment.findMany({ where: { lecturerId: l.id, isActive: true }, include: { offering: { include: { course: true, semester: { include: { session: true } }, resultSheet: { include: { entries: { select: { total: true } } } } } } } });
    return asg.map((a) => {
      const s = a.offering.resultSheet;
      return { offeringId: a.offeringId, code: a.offering.course.code, title: a.offering.course.title, semester: `${a.offering.semester.name}, ${a.offering.semester.session.name}`, status: s?.status ?? 'NOT_STARTED', students: s?.entries.length ?? null, entered: s ? s.entries.filter((e) => e.total !== null).length : null, returnNote: s?.returnNote ?? null };
    });
  }

  async openSheet(userId: string, offeringId: string, ip?: string) {
    const l = await this.lecturerOf(userId);
    await this.assertTeaches(l.id, offeringId);
    const existing = await this.prisma.resultSheet.findUnique({ where: { offeringId } });
    if (existing) { if (EDITABLE.includes(existing.status)) await this.syncEntries(existing.id, offeringId); return { id: existing.id }; }
    const [rules, scale] = await Promise.all([this.rules(l.institutionId), this.activeScale(l.institutionId)]);
    if (rules.caMax === null || rules.examMax === null) throw new BadRequestException('The university has not set how marks are split between continuous assessment and the exam. Ask an administrator to set it under Grading rules.');
    if (!scale) throw new BadRequestException('No grading scale has been set. Ask an administrator.');
    const sheet = await this.prisma.resultSheet.create({ data: { institutionId: l.institutionId, offeringId, scaleId: scale.id, caMax: rules.caMax, examMax: rules.examMax } });
    await this.syncEntries(sheet.id, offeringId);
    await this.audit.log({ institutionId: l.institutionId, actorUserId: userId, action: 'results.sheet_open', entityType: 'ResultSheet', entityId: sheet.id, after: { caMax: rules.caMax, examMax: rules.examMax }, ipAddress: ip });
    return { id: sheet.id };
  }

  private async mySheet(userId: string, id: string) {
    const l = await this.lecturerOf(userId);
    const s = await this.mustSheet(l.institutionId, id);
    await this.assertTeaches(l.id, s.offeringId);
    return { l, s };
  }

  async lecturerSheet(userId: string, id: string) {
    const { s } = await this.mySheet(userId, id);
    if (EDITABLE.includes(s.status)) { await this.syncEntries(s.id, s.offeringId); return { ...this.map(await this.mustSheet(s.institutionId, id)), editable: true }; }
    return { ...this.map(s), editable: false };
  }

  async saveScores(userId: string, id: string, scores: ScoreDto[], ip?: string) {
    const { s } = await this.mySheet(userId, id);
    if (!EDITABLE.includes(s.status)) throw new ConflictException('These results are locked. They have been submitted.');
    const bands = this.bandsOf(s.scale);
    const byStudent = new Map(s.entries.map((e) => [e.studentId, e]));
    const updates: { id: string; data: any }[] = [];
    const errors: string[] = [];
    for (const sc of scores) {
      const e = byStudent.get(sc.studentId);
      if (!e) { errors.push('A student in the list is not registered for this course.'); continue; }
      const name = `${e.student.lastName} ${e.student.firstName}`;
      const ca = sc.ca !== undefined ? sc.ca : e.ca, exam = sc.exam !== undefined ? sc.exam : e.exam;
      const p = checkScore(ca, s.caMax, `${name}: CA`) ?? checkScore(exam, s.examMax, `${name}: exam`);
      if (p) { errors.push(p); continue; }
      const total = totalOf(ca, exam), band = total !== null ? gradeFor(total, bands) : null;
      updates.push({ id: e.id, data: { ca, exam, total, grade: band?.grade ?? null, points: band?.points ?? null, isPass: band?.isPass ?? null } });
    }
    if (errors.length) throw new BadRequestException(errors.slice(0, 6).join('\n'));
    await this.prisma.$transaction(updates.map((u) => this.prisma.resultEntry.update({ where: { id: u.id }, data: u.data })));
    await this.audit.log({ institutionId: s.institutionId, actorUserId: userId, action: 'results.scores_save', entityType: 'ResultSheet', entityId: id, after: { course: s.offering.course.code, rows: updates.length }, ipAddress: ip });
    return { saved: updates.length };
  }

  async submit(userId: string, id: string, ip?: string) {
    const { s } = await this.mySheet(userId, id);
    if (!EDITABLE.includes(s.status)) throw new ConflictException('These results have already been submitted.');
    await this.syncEntries(s.id, s.offeringId);
    const fresh = await this.mustSheet(s.institutionId, id);
    if (!fresh.entries.length) throw new BadRequestException('No students are registered for this course.');
    const missing = fresh.entries.filter((e) => e.total === null).length;
    if (missing) throw new BadRequestException(`${missing} student(s) still have no CA or exam mark. Enter a mark for everyone, using 0 for a student who did not sit.`);
    await this.prisma.resultSheet.update({ where: { id }, data: { status: 'SUBMITTED', submittedById: userId, submittedAt: new Date(), returnNote: null } });
    await this.audit.log({ institutionId: s.institutionId, actorUserId: userId, action: 'results.submit', entityType: 'ResultSheet', entityId: id, after: { course: s.offering.course.code, students: fresh.entries.length }, ipAddress: ip });
    await this.tell(s.institutionId, await this.adminIds(s.institutionId, 'results.review'), 'Results submitted for review', `${s.offering.course.code} (${s.offering.semester.name}) is waiting for review.`);
    return { status: 'SUBMITTED' };
  }

  // ───────────── administrators ─────────────
  async listSheets(institutionId: string, semesterId: string) {
    const rows = await this.prisma.resultSheet.findMany({ where: { institutionId, offering: { semesterId } }, include: { offering: { include: { course: true } }, entries: { select: { total: true, isPass: true } } }, orderBy: { updatedAt: 'desc' } });
    return rows.map((s) => ({ id: s.id, status: s.status, code: s.offering.course.code, title: s.offering.course.title, students: s.entries.length, passed: s.entries.filter((e) => e.isPass).length, updatedAt: s.updatedAt }));
  }

  async adminSheet(actor: AuthUser, id: string) {
    const s = await this.mustSheet(actor.institutionId, id);
    const [review, approve, amend, isSuper] = await Promise.all([this.can(actor.userId, 'results.review'), this.can(actor.userId, 'results.approve'), this.can(actor.userId, 'results.amend'), this.gov.isSuper(actor.userId)]);
    return {
      ...this.map(s),
      amendments: s.amendments.slice(0, 30).map((a) => ({ id: a.id, student: `${a.entry.student.lastName} ${a.entry.student.firstName}`, before: a.before, after: a.after, reason: a.reason, createdAt: a.createdAt })),
      can: { review: review && s.status === 'SUBMITTED', decide: approve && s.status === 'REVIEWED' && (isSuper || s.reviewedById !== actor.userId), publish: approve && s.status === 'APPROVED', amend: amend && s.status === 'PUBLISHED' },
    };
  }

  private async lecturerUsers(offeringId: string) { return this.notify.offeringAudience(offeringId, { students: false, lecturers: true }); }

  async review(actor: AuthUser, id: string, approve: boolean, note: string | undefined, ip?: string) {
    const s = await this.mustSheet(actor.institutionId, id);
    if (s.status !== 'SUBMITTED') throw new ConflictException('These results are not waiting for review.');
    if (!approve && !note?.trim()) throw new BadRequestException('Say what needs correcting, so the lecturer knows.');
    if (approve) {
      await this.prisma.resultSheet.update({ where: { id }, data: { status: 'REVIEWED', reviewedById: actor.userId, reviewedAt: new Date(), reviewNote: note?.trim() || null } });
      await this.tell(s.institutionId, (await this.adminIds(s.institutionId, 'results.approve')).filter((x) => x !== actor.userId), 'Results ready for approval', `${s.offering.course.code} (${s.offering.semester.name}) has been reviewed.`);
    } else {
      await this.prisma.resultSheet.update({ where: { id }, data: { status: 'RETURNED', returnNote: note!.trim(), reviewedById: actor.userId, reviewedAt: new Date() } });
      await this.tell(s.institutionId, await this.lecturerUsers(s.offeringId), 'Results returned for correction', `${s.offering.course.code}: ${note!.trim()}`);
    }
    await this.audit.log({ institutionId: s.institutionId, actorUserId: actor.userId, action: approve ? 'results.review_pass' : 'results.review_return', entityType: 'ResultSheet', entityId: id, after: { course: s.offering.course.code }, reason: note, ipAddress: ip });
    return { status: approve ? 'REVIEWED' : 'RETURNED' };
  }

  async decide(actor: AuthUser, id: string, approve: boolean, note: string | undefined, publish: boolean, ip?: string) {
    const s = await this.mustSheet(actor.institutionId, id);
    if (s.status !== 'REVIEWED') throw new ConflictException('These results are not waiting for approval.');
    if (s.reviewedById === actor.userId && !(await this.gov.isSuper(actor.userId))) throw new ForbiddenException('The person who reviewed the results cannot also approve them.');
    if (!approve && !note?.trim()) throw new BadRequestException('Say what needs correcting.');
    if (!approve) {
      await this.prisma.resultSheet.update({ where: { id }, data: { status: 'RETURNED', returnNote: note!.trim() } });
      await this.tell(s.institutionId, await this.lecturerUsers(s.offeringId), 'Results returned for correction', `${s.offering.course.code}: ${note!.trim()}`);
      await this.audit.log({ institutionId: s.institutionId, actorUserId: actor.userId, action: 'results.reject', entityType: 'ResultSheet', entityId: id, after: { course: s.offering.course.code }, reason: note, ipAddress: ip });
      return { status: 'RETURNED' };
    }
    await this.prisma.resultSheet.update({ where: { id }, data: { status: 'APPROVED', approvedById: actor.userId, approvedAt: new Date() } });
    await this.audit.log({ institutionId: s.institutionId, actorUserId: actor.userId, action: 'results.approve', entityType: 'ResultSheet', entityId: id, after: { course: s.offering.course.code }, reason: note, approvedById: actor.userId, ipAddress: ip });
    return publish ? this.publish(actor, id, ip) : { status: 'APPROVED' };
  }

  async publish(actor: AuthUser, id: string, ip?: string) {
    const s = await this.mustSheet(actor.institutionId, id);
    if (s.status !== 'APPROVED') throw new ConflictException('Only approved results can be published.');
    if (s.entries.some((e) => e.total === null)) throw new BadRequestException('Some students have no total.');
    const session = s.offering.semester.session.name;
    await this.prisma.$transaction(async (tx) => {
      await tx.resultSheet.update({ where: { id }, data: { status: 'PUBLISHED', publishedById: actor.userId, publishedAt: new Date() } });
      // The published results feed carryovers and prerequisites.
      for (const e of s.entries) {
        const prior = await tx.studentCourseHistory.count({ where: { studentId: e.studentId, courseId: s.offering.courseId } });
        await tx.studentCourseHistory.create({ data: { institutionId: s.institutionId, studentId: e.studentId, courseId: s.offering.courseId, sessionLabel: session, outcome: e.isPass ? 'PASSED' : 'FAILED', grade: e.grade, score: e.total, attemptNo: prior + 1, recordedById: actor.userId } });
      }
      await this.audit.log({ institutionId: s.institutionId, actorUserId: actor.userId, action: 'results.publish', entityType: 'ResultSheet', entityId: id, after: { course: s.offering.course.code, students: s.entries.length }, approvedById: s.approvedById ?? undefined, ipAddress: ip }, tx);
    }, { timeout: 120000 });
    const students = await this.prisma.student.findMany({ where: { id: { in: s.entries.map((e) => e.studentId) } }, select: { userId: true } });
    await this.tell(s.institutionId, students.map((x) => x.userId), `Results published: ${s.offering.course.code}`, `Your result for ${s.offering.course.title} is now available under Results.`);
    return { status: 'PUBLISHED' };
  }

  /** Corrects a published result. The original stays on record. Anyone but the Super Admin needs approval first (see the controller). */
  async amend(actor: AuthUser, entryId: string, data: AmendDto, ip?: string) {
    const e = await this.prisma.resultEntry.findUnique({ where: { id: entryId }, include: { sheet: { include: { scale: { include: { bands: true } }, offering: { include: { course: true, semester: { include: { session: true } } } } } }, student: true } });
    if (!e || e.sheet.institutionId !== actor.institutionId) throw new NotFoundException('Result not found');
    if (e.sheet.status !== 'PUBLISHED') throw new ConflictException('Only published results are amended this way. Return the sheet to the lecturer instead.');
    if (data.ca === undefined && data.exam === undefined) throw new BadRequestException('Give a new CA or exam mark.');
    const ca = data.ca ?? e.ca, exam = data.exam ?? e.exam;
    const bad = checkScore(ca, e.sheet.caMax, 'CA') ?? checkScore(exam, e.sheet.examMax, 'Exam');
    if (bad) throw new BadRequestException(bad);
    const total = totalOf(ca, exam)!, band = gradeFor(total, this.bandsOf(e.sheet.scale))!;
    const before = { ca: e.ca, exam: e.exam, total: e.total, grade: e.grade, points: e.points };
    const after = { ca, exam, total, grade: band.grade, points: band.points };
    const session = e.sheet.offering.semester.session.name;
    await this.prisma.$transaction(async (tx) => {
      await tx.resultEntry.update({ where: { id: entryId }, data: { ca, exam, total, grade: band.grade, points: band.points, isPass: band.isPass } });
      await tx.resultAmendment.create({ data: { sheetId: e.sheetId, entryId, before, after, reason: data.reason.trim(), requestedById: actor.userId } });
      const hist = await tx.studentCourseHistory.findFirst({ where: { studentId: e.studentId, courseId: e.sheet.offering.courseId, sessionLabel: session }, orderBy: { createdAt: 'desc' } });
      const h = { outcome: band.isPass ? ('PASSED' as const) : ('FAILED' as const), grade: band.grade, score: total };
      if (hist) await tx.studentCourseHistory.update({ where: { id: hist.id }, data: h });
      else await tx.studentCourseHistory.create({ data: { institutionId: e.sheet.institutionId, studentId: e.studentId, courseId: e.sheet.offering.courseId, sessionLabel: session, attemptNo: 1, recordedById: actor.userId, ...h } });
      await this.audit.log({ institutionId: e.sheet.institutionId, actorUserId: actor.userId, action: 'results.amend', entityType: 'ResultEntry', entityId: entryId, before, after, reason: data.reason.trim(), ipAddress: ip }, tx);
    }, { timeout: 30000 });
    await this.tell(e.sheet.institutionId, [e.student.userId], `Result amended: ${e.sheet.offering.course.code}`, `Your result was corrected. Open Results to see it.`);
    return { ok: true };
  }

  // ───────────── scores from a file ─────────────
  /** Reads an uploaded .xlsx or .csv and shows how each row matches a registered student. Nothing is saved here. */
  async previewScores(userId: string, id: string, file: any, ip?: string) {
    const { s } = await this.mySheet(userId, id);
    if (!EDITABLE.includes(s.status)) throw new ConflictException('These results are locked. They have been submitted.');
    const buf: Buffer | undefined = file?.buffer;
    if (!buf?.length) throw new BadRequestException('Choose a file first.');
    const fileName: string = file.originalname ?? 'file';
    const ext = fileName.split('.').pop()!.toLowerCase();
    let grid: unknown[][];
    if (ext === 'xlsx') {
      if (buf.subarray(0, 4).toString('hex') !== '504b0304') throw new BadRequestException('That does not look like a real .xlsx file.');
      try { grid = await gridFromXlsx(buf); } catch { throw new BadRequestException('That file could not be opened. It may be damaged or password protected.'); }
    } else if (ext === 'csv') {
      if (buf.subarray(0, 4096).includes(0)) throw new BadRequestException('That does not look like a CSV text file.');
      grid = parseCsv(buf.toString('utf8'));
    } else if (ext === 'xls') throw new BadRequestException('Old .xls files cannot be read. Open it in Excel, choose Save As, pick .xlsx (or CSV), and upload that.');
    else throw new BadRequestException('Upload an .xlsx or .csv file.');

    const m = mapScoreGrid(grid);
    if (m.headerRow < 0) throw new BadRequestException(`Could not find the table. Needed: ${m.missing.join('; ')}. For example the columns Matric Number, Name, CA, Exam.`);
    await this.syncEntries(s.id, s.offeringId);
    const fresh = await this.mustSheet(s.institutionId, id);
    const index = new Map<string, (typeof fresh.entries)[number]>();
    for (const e of fresh.entries) { index.set(normId(e.student.universityId), e); if (e.student.matricNumber) index.set(normId(e.student.matricNumber), e); }

    const seen = new Set<string>();
    const rows = m.rows.slice(0, 2000).map((r) => {
      const problems = [...r.problems];
      const hit = r.keys.map((k) => index.get(normId(k))).find(Boolean);
      if (r.keys.length && !hit) problems.push(`"${r.keys[0]}" is not a student registered for this course.`);
      if (hit) {
        if (seen.has(hit.studentId)) problems.push('This student appears more than once in the file.');
        seen.add(hit.studentId);
        const bad = checkScore(r.ca ?? null, s.caMax, 'CA') ?? checkScore(r.exam ?? null, s.examMax, 'Exam');
        if (bad) problems.push(bad);
        if (r.ca === undefined && r.exam === undefined && !r.problems.length) problems.push('There is no mark on this row.');
      }
      return { rowNumber: r.rowNumber, key: r.keys[0] ?? '', fileName: r.name, studentId: hit?.studentId ?? null, student: hit ? `${hit.student.lastName} ${hit.student.firstName}` : null, ca: r.ca ?? null, exam: r.exam ?? null, problems };
    });
    const missing = fresh.entries.filter((e) => !seen.has(e.studentId));
    const ready = rows.filter((r) => !r.problems.length).length;
    await this.audit.log({ institutionId: s.institutionId, actorUserId: userId, action: 'results.scores_upload', entityType: 'ResultSheet', entityId: id, after: { course: s.offering.course.code, file: fileName, sha256: createHash('sha256').update(buf).digest('hex'), rows: rows.length, ready }, ipAddress: ip });
    return {
      fileName, hasCa: m.hasCa, hasExam: m.hasExam, rows, ready, truncated: m.rows.length > 2000,
      notInFile: { count: missing.length, sample: missing.slice(0, 10).map((e) => `${e.student.lastName} ${e.student.firstName} (${e.student.universityId})`) },
    };
  }

  // ───────────── a sheet as an Excel file ─────────────
  async exportLinkForLecturer(userId: string, id: string, baseUrl: string) {
    const { s } = await this.mySheet(userId, id);
    return { url: `${baseUrl}/result-files/${signLink({ k: 'rs', s: id, i: s.institutionId }, 900)}` };
  }
  async exportLinkForAdmin(actor: AuthUser, id: string, baseUrl: string) {
    if (!(await this.can(actor.userId, 'results.review')) && !(await this.can(actor.userId, 'results.approve'))) throw new ForbiddenException('You do not have permission to export results.');
    await this.mustSheet(actor.institutionId, id);
    await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'results.export', entityType: 'ResultSheet', entityId: id });
    return { url: `${baseUrl}/result-files/${signLink({ k: 'rs', s: id, i: actor.institutionId }, 900)}` };
  }

  /** Headings match what the upload understands, so a downloaded sheet can be filled in and uploaded again. */
  async exportFile(sheetId: string, institutionId: string) {
    const s = await this.mustSheet(institutionId, sheetId);
    const official = s.status === 'PUBLISHED';
    const columns = [{ label: 'Matric Number', width: 1.6 }, { label: 'University ID', width: 1.6 }, { label: 'Name', width: 3 }, { label: 'CA', width: 0.9 }, { label: 'Exam', width: 0.9 }, { label: 'Total', width: 0.9 }, { label: 'Grade', width: 0.8 }, { label: 'Points', width: 0.8 }];
    const rows = s.entries.map((e) => [e.student.matricNumber ?? '', e.student.universityId, `${e.student.lastName} ${e.student.firstName}`, e.ca ?? '', e.exam ?? '', e.total ?? '', e.grade ?? '', e.points ?? '']);
    const buffer = await buildXlsx(
      { title: `${s.offering.course.code} ${s.offering.course.title}`, subtitle: `Results  |  ${s.offering.semester.name}, ${s.offering.semester.session.name}  |  CA out of ${s.caMax}, exam out of ${s.examMax}  |  ${s.status}`, official,
        about: [`Status ${s.status}`, official ? 'Published results.' : 'Not published. Marks may still change.', `Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`] },
      columns, rows as any,
    );
    return { buffer, filename: `results-${s.offering.course.code}${official ? '' : '-DRAFT'}.xlsx` };
  }

  // ───────────── a student's record ─────────────
  private async record(studentId: string) {
    const student = await this.prisma.student.findUnique({ where: { id: studentId }, include: { programme: true } });
    if (!student) throw new NotFoundException('Student not found');
    const [rows, rules, scale] = await Promise.all([
      this.prisma.resultEntry.findMany({ where: { studentId, sheet: { status: 'PUBLISHED' } }, include: { sheet: { include: { offering: { include: { course: true, semester: { include: { session: true } } } } } } } }),
      this.rules(student.institutionId), this.activeScale(student.institutionId),
    ]);
    const sems = new Map<string, { label: string; start: number; items: (CourseResult & { ca: number | null; exam: number | null })[] }>();
    for (const r of rows) {
      const sem = r.sheet.offering.semester;
      if (!sems.has(sem.id)) sems.set(sem.id, { label: `${sem.session.name}, ${sem.name}`, start: sem.startDate.getTime(), items: [] });
      sems.get(sem.id)!.items.push({
        courseId: r.sheet.offering.courseId, code: r.sheet.offering.course.code, title: r.sheet.offering.course.title, credits: r.sheet.offering.course.credits,
        total: r.total!, grade: r.grade!, points: r.points!, isPass: !!r.isPass, ca: r.ca, exam: r.exam, semesterOrder: sem.startDate.getTime(),
      });
    }
    const ordered = Array.from(sems.values()).sort((a, b) => a.start - b.start);
    const all = ordered.flatMap((s) => s.items);
    const latest = latestAttempts(all);
    const cgpa = gpa(latest);
    return {
      student, bands: scale ? this.bandsOf(scale) : [],
      semesters: ordered.map((s) => ({ label: s.label, gpa: gpa(s.items), credits: s.items.reduce((n, i) => n + i.credits, 0), courses: s.items.map((i) => ({ code: i.code, title: i.title, credits: i.credits, ca: i.ca, exam: i.exam, total: i.total, grade: i.grade, points: i.points, isPass: i.isPass })) })),
      cgpa, creditsEarned: latest.filter((i) => i.isPass).reduce((n, i) => n + i.credits, 0),
      carryovers: latest.filter((i) => !i.isPass).map((i) => ({ code: i.code, title: i.title, credits: i.credits })),
      standing: standingFor(cgpa, rules),
    };
  }

  async studentResults(userId: string) {
    const st = await this.prisma.student.findUnique({ where: { userId } });
    if (!st) throw new ForbiddenException('Student profile not found');
    const { student, bands, ...rest } = await this.record(st.id);
    return rest;
  }

  // ───────────── transcript ─────────────
  async transcriptLinkForStudent(actor: AuthUser, baseUrl: string) {
    const st = await this.prisma.student.findUnique({ where: { userId: actor.userId } });
    if (!st) throw new ForbiddenException('Student profile not found');
    return { url: `${baseUrl}/transcripts/${signLink({ k: 'tr', s: st.id, i: st.institutionId }, 900)}` };
  }
  async transcriptLinkForAdmin(actor: AuthUser, studentId: string, baseUrl: string) {
    const st = await this.prisma.student.findFirst({ where: { id: studentId, institutionId: actor.institutionId } });
    if (!st) throw new NotFoundException('Student not found');
    await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'results.transcript_issue', entityType: 'Student', entityId: studentId });
    return { url: `${baseUrl}/transcripts/${signLink({ k: 'tr', s: st.id, i: st.institutionId }, 900)}` };
  }

  async transcriptFile(studentId: string, institutionId: string) {
    const r = await this.record(studentId);
    if (r.student.institutionId !== institutionId) throw new NotFoundException();
    const inst = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { name: true } });
    const buffer = await buildTranscript({
      institution: inst?.name ?? 'University',
      student: { name: `${r.student.firstName} ${r.student.lastName}`, universityId: r.student.universityId, matricNumber: r.student.matricNumber, programme: r.student.programme?.name ?? null, level: r.student.currentLevel },
      semesters: r.semesters.map((s) => ({ label: s.label, gpa: s.gpa, credits: s.credits, courses: s.courses })), cgpa: r.cgpa, creditsEarned: r.creditsEarned, standing: r.standing, bands: r.bands, generated: new Date().toISOString().slice(0, 10),
    });
    return { buffer, filename: `transcript-${r.student.universityId}.pdf` };
  }
}
