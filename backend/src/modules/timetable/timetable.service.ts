import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../../common/auth-user';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ExceptionDto, SlotDto, UpdateSlotDto, UpdateVenueDto, VenueDto } from './timetable.dto';
import { addDays, dayOfWeek, expand, fromMinutes, localDate, overlaps, parseDate, toMinutes, WEEKDAYS } from './timetable.util';

interface Candidate { dayOfWeek: number; start: number; end: number; venueId: string | null; classGroup: string | null }

@Injectable()
export class TimetableService {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotificationsService) {}

  private async tz(institutionId: string) {
    const i = await this.prisma.institution.findUnique({ where: { id: institutionId }, select: { settings: true } });
    return ((i?.settings as any)?.timezone as string) || 'Africa/Lagos';
  }

  private range(start: string, end: string) {
    const s = toMinutes(start), e = toMinutes(end);
    if (s === null || e === null) throw new BadRequestException('Write times like 09:30.');
    if (e - s < 15) throw new BadRequestException('A class must last at least 15 minutes and end after it starts.');
    return { s, e };
  }

  // ───────── venues ─────────
  listVenues(institutionId: string) { return this.prisma.venue.findMany({ where: { institutionId }, orderBy: { name: 'asc' } }); }
  async createVenue(a: AuthUser, dto: VenueDto) {
    try {
      const v = await this.prisma.venue.create({ data: { institutionId: a.institutionId, name: dto.name.trim(), capacity: dto.capacity } });
      await this.audit.log({ institutionId: a.institutionId, actorUserId: a.userId, action: 'venue.create', entityType: 'Venue', entityId: v.id, after: { name: v.name } });
      return v;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('A venue with that name already exists.');
      throw e;
    }
  }
  async updateVenue(a: AuthUser, id: string, dto: UpdateVenueDto) {
    const before = await this.prisma.venue.findFirst({ where: { id, institutionId: a.institutionId } });
    if (!before) throw new NotFoundException();
    const v = await this.prisma.venue.update({ where: { id }, data: { ...dto, ...(dto.name ? { name: dto.name.trim() } : {}) } });
    await this.audit.log({ institutionId: a.institutionId, actorUserId: a.userId, action: 'venue.update', entityType: 'Venue', entityId: id, before, after: v });
    return v;
  }

  // ───────── clash detection ─────────
  private async lecturerClash(offeringId: string, otherOfferingIds: string[]) {
    const rows = await this.prisma.lecturerCourseAssignment.findMany({ where: { isActive: true, offeringId: { in: [offeringId, ...otherOfferingIds] } } });
    const mine = new Set(rows.filter((r) => r.offeringId === offeringId).map((r) => r.lecturerId));
    return otherOfferingIds.find((o) => rows.some((r) => r.offeringId === o && mine.has(r.lecturerId)));
  }

  /** Room, lecturer and same-group clashes always block. A clash for the same programme and level needs an explicit OK. */
  private async checkClashes(offering: any, c: Candidate, excludeSlotId: string | null, acceptStudentClash: boolean) {
    const slots = await this.prisma.timetableSlot.findMany({
      where: { offering: { semesterId: offering.semesterId }, isActive: true, dayOfWeek: c.dayOfWeek, ...(excludeSlotId ? { NOT: { id: excludeSlotId } } : {}) },
      include: { offering: { include: { course: true, targets: true } }, venue: true },
    });
    const clash = slots.filter((s) => overlaps(c.start, c.end, s.startMinute, s.endMinute));
    if (!clash.length) return;
    const when = (s: any) => `${fromMinutes(s.startMinute)}-${fromMinutes(s.endMinute)}`;
    if (c.venueId) {
      const r = clash.find((s) => s.venueId === c.venueId);
      if (r) throw new ConflictException(`${r.venue!.name} is already used by ${r.offering.course.code} at ${when(r)} on ${WEEKDAYS[c.dayOfWeek]}.`);
    }
    const sameCourse = clash.find((s) => s.offeringId === offering.id && (s.classGroup ?? '') === (c.classGroup ?? ''));
    if (sameCourse) throw new ConflictException('This course already has a class at that time for the same group.');
    const lec = await this.lecturerClash(offering.id, Array.from(new Set(clash.filter((s) => s.offeringId !== offering.id).map((s) => s.offeringId))));
    if (lec) {
      const s = clash.find((x) => x.offeringId === lec)!;
      throw new ConflictException(`A lecturer of this course is already teaching ${s.offering.course.code} at ${when(s)}.`);
    }
    if (!acceptStudentClash) {
      const mine = new Set(offering.targets.map((t: any) => `${t.programmeId}|${t.level}`));
      const s = clash.find((x) => x.offeringId !== offering.id && x.offering.targets.some((t: any) => mine.has(`${t.programmeId}|${t.level}`)));
      if (s) throw new ConflictException(`${s.offering.course.code} runs at ${when(s)}, at the same time, for the same programme and level. Turn on "Allow clash for students" if that is intended.`);
    }
  }

  // ───────── weekly slots ─────────
  async createSlot(a: AuthUser, dto: SlotDto, ip?: string) {
    const offering = await this.prisma.courseOffering.findFirst({ where: { id: dto.offeringId, institutionId: a.institutionId }, include: { course: true, targets: true } });
    if (!offering) throw new BadRequestException('Unknown course offering.');
    const { s, e } = this.range(dto.start, dto.end);
    if (dto.venueId && !(await this.prisma.venue.findFirst({ where: { id: dto.venueId, institutionId: a.institutionId, isActive: true } }))) throw new BadRequestException('Unknown venue.');
    await this.checkClashes(offering, { dayOfWeek: dto.dayOfWeek, start: s, end: e, venueId: dto.venueId ?? null, classGroup: dto.classGroup?.trim() || null }, null, !!dto.acceptStudentClash);
    const slot = await this.prisma.timetableSlot.create({ data: { institutionId: a.institutionId, offeringId: dto.offeringId, dayOfWeek: dto.dayOfWeek, startMinute: s, endMinute: e, venueId: dto.venueId, classGroup: dto.classGroup?.trim() || null } });
    await this.audit.log({ institutionId: a.institutionId, actorUserId: a.userId, action: 'timetable.slot_create', entityType: 'TimetableSlot', entityId: slot.id, after: { course: offering.course.code, day: WEEKDAYS[slot.dayOfWeek], start: fromMinutes(s), end: fromMinutes(e) }, ipAddress: ip });
    return { id: slot.id };
  }

  async updateSlot(a: AuthUser, id: string, dto: UpdateSlotDto, ip?: string) {
    const slot = await this.prisma.timetableSlot.findFirst({ where: { id, institutionId: a.institutionId }, include: { offering: { include: { course: true, targets: true } } } });
    if (!slot) throw new NotFoundException();
    const next = {
      dayOfWeek: dto.dayOfWeek ?? slot.dayOfWeek, start: dto.start !== undefined ? toMinutes(dto.start) : slot.startMinute, end: dto.end !== undefined ? toMinutes(dto.end) : slot.endMinute,
      venueId: dto.venueId ?? slot.venueId, classGroup: dto.classGroup !== undefined ? dto.classGroup.trim() || null : slot.classGroup,
    };
    if (next.start === null || next.end === null || next.end - next.start < 15) throw new BadRequestException('A class must last at least 15 minutes and end after it starts.');
    if (dto.isActive !== false) await this.checkClashes(slot.offering, next as Candidate, id, !!dto.acceptStudentClash);
    const after = await this.prisma.timetableSlot.update({
      where: { id }, data: { dayOfWeek: next.dayOfWeek, startMinute: next.start, endMinute: next.end, venueId: next.venueId, classGroup: next.classGroup, ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}) },
    });
    await this.audit.log({ institutionId: a.institutionId, actorUserId: a.userId, action: dto.isActive === false ? 'timetable.slot_remove' : 'timetable.slot_update', entityType: 'TimetableSlot', entityId: id, before: { day: slot.dayOfWeek, start: slot.startMinute, end: slot.endMinute, venueId: slot.venueId }, after: { day: after.dayOfWeek, start: after.startMinute, end: after.endMinute, venueId: after.venueId }, ipAddress: ip });
    return { ok: true };
  }

  // ───────── one-off changes ─────────
  async createException(a: AuthUser, slotId: string, dto: ExceptionDto, ip?: string) {
    const slot = await this.prisma.timetableSlot.findFirst({ where: { id: slotId, institutionId: a.institutionId, isActive: true }, include: { offering: { include: { course: true } } } });
    if (!slot) throw new NotFoundException('Class not found');
    if (!parseDate(dto.date)) throw new BadRequestException('That is not a real date.');
    if (dayOfWeek(dto.date) !== slot.dayOfWeek) throw new BadRequestException(`This class is on ${WEEKDAYS[slot.dayOfWeek]}s, and ${dto.date} is not a ${WEEKDAYS[slot.dayOfWeek]}.`);
    const tz = await this.tz(a.institutionId);
    if (dto.date < localDate(new Date(), tz)) throw new BadRequestException('You cannot change a class that has already passed.');

    let ns: number | null = null, ne: number | null = null;
    if (dto.change === 'MOVED') {
      if (!dto.newStart && !dto.newEnd && !dto.newVenueId) throw new BadRequestException('Give a new time or a new venue.');
      ns = dto.newStart ? toMinutes(dto.newStart) : slot.startMinute;
      ne = dto.newEnd ? toMinutes(dto.newEnd) : slot.endMinute;
      if (ns === null || ne === null || ne - ns < 15) throw new BadRequestException('A class must last at least 15 minutes and end after it starts.');
      if (dto.newVenueId && !(await this.prisma.venue.findFirst({ where: { id: dto.newVenueId, institutionId: a.institutionId, isActive: true } }))) throw new BadRequestException('Unknown venue.');
      // The moved class must not collide with what is really happening on that date.
      const others = await this.prisma.timetableSlot.findMany({ where: { offering: { semesterId: (await this.prisma.courseOffering.findUnique({ where: { id: slot.offeringId } }))!.semesterId }, isActive: true, NOT: { id: slot.id } } });
      const exs = await this.prisma.timetableException.findMany({ where: { slotId: { in: others.map((o) => o.id) }, date: dto.date } });
      const that = expand(others as any, exs as any, dto.date, dto.date).filter((o) => o.status !== 'CANCELLED' && overlaps(ns!, ne!, o.startMinute, o.endMinute));
      const venueId = dto.newVenueId ?? slot.venueId;
      const room = venueId ? that.find((o) => o.venueId === venueId) : undefined;
      if (room) throw new ConflictException('That venue is in use at the new time on that date.');
      const lec = await this.lecturerClash(slot.offeringId, Array.from(new Set(that.map((o) => o.offeringId))));
      if (lec) throw new ConflictException('A lecturer of this course is teaching another class at the new time.');
    }

    const venueName = dto.newVenueId ? (await this.prisma.venue.findUnique({ where: { id: dto.newVenueId } }))?.name : undefined;
    const ex = await this.prisma.timetableException.upsert({
      where: { slotId_date: { slotId, date: dto.date } },
      update: { change: dto.change, newStartMinute: ns, newEndMinute: ne, newVenueId: dto.newVenueId ?? null, note: dto.note?.trim() || null, createdById: a.userId },
      create: { institutionId: a.institutionId, slotId, date: dto.date, change: dto.change, newStartMinute: ns, newEndMinute: ne, newVenueId: dto.newVenueId, note: dto.note?.trim() || null, createdById: a.userId },
    });
    await this.audit.log({ institutionId: a.institutionId, actorUserId: a.userId, action: dto.change === 'CANCELLED' ? 'timetable.class_cancel' : 'timetable.class_move', entityType: 'TimetableException', entityId: ex.id, after: { course: slot.offering.course.code, date: dto.date, note: dto.note }, reason: dto.note, ipAddress: ip });
    const code = slot.offering.course.code;
    await this.notify.notifyOffering(a.institutionId, slot.offeringId, dto.change === 'CANCELLED'
      ? { type: 'TIMETABLE', title: `Class cancelled: ${code}`, body: `${code} on ${dto.date} (${fromMinutes(slot.startMinute)}) is cancelled.${dto.note ? ` ${dto.note}` : ''}` }
      : { type: 'TIMETABLE', title: `Class moved: ${code}`, body: `${code} on ${dto.date} is now ${fromMinutes(ns!)}-${fromMinutes(ne!)}${venueName ? ` at ${venueName}` : ''}.${dto.note ? ` ${dto.note}` : ''}` });
    return { id: ex.id };
  }

  async deleteException(a: AuthUser, id: string, ip?: string) {
    const ex = await this.prisma.timetableException.findFirst({ where: { id, institutionId: a.institutionId } });
    if (!ex) throw new NotFoundException();
    await this.prisma.timetableException.delete({ where: { id } });
    await this.audit.log({ institutionId: a.institutionId, actorUserId: a.userId, action: 'timetable.change_undo', entityType: 'TimetableException', entityId: id, before: { date: ex.date, change: ex.change }, ipAddress: ip });
    return { ok: true };
  }

  // ───────── reading ─────────
  async adminList(institutionId: string, semesterId: string) {
    const tz = await this.tz(institutionId);
    const slots = await this.prisma.timetableSlot.findMany({
      where: { institutionId, isActive: true, offering: { semesterId } }, orderBy: [{ dayOfWeek: 'asc' }, { startMinute: 'asc' }],
      include: { offering: { include: { course: true } }, venue: true },
    });
    const changes = await this.prisma.timetableException.findMany({ where: { slotId: { in: slots.map((s) => s.id) }, date: { gte: localDate(new Date(), tz) } }, orderBy: { date: 'asc' }, include: { newVenue: true } });
    return {
      slots: slots.map((s) => ({ id: s.id, offeringId: s.offeringId, courseCode: s.offering.course.code, courseTitle: s.offering.course.title, dayOfWeek: s.dayOfWeek, day: WEEKDAYS[s.dayOfWeek], start: fromMinutes(s.startMinute), end: fromMinutes(s.endMinute), venueId: s.venueId, venue: s.venue?.name ?? null, classGroup: s.classGroup })),
      changes: changes.map((c) => ({ id: c.id, slotId: c.slotId, date: c.date, change: c.change, newStart: c.newStartMinute !== null ? fromMinutes(c.newStartMinute) : null, newEnd: c.newEndMinute !== null ? fromMinutes(c.newEndMinute) : null, newVenue: c.newVenue?.name ?? null, note: c.note })),
    };
  }

  /** The real classes over the next few days, for a set of course offerings. */
  async occurrences(institutionId: string, offeringIds: string[], days = 14) {
    const tz = await this.tz(institutionId);
    const from = localDate(new Date(), tz);
    const to = addDays(from, Math.min(Math.max(days, 1), 60) - 1);
    const slots = await this.prisma.timetableSlot.findMany({ where: { offeringId: { in: offeringIds }, isActive: true }, include: { offering: { include: { course: true, semester: true } }, venue: true } });
    const exs = await this.prisma.timetableException.findMany({ where: { slotId: { in: slots.map((s) => s.id) }, date: { gte: from, lte: to } }, include: { newVenue: true } });
    const venues = new Map<string, string>();
    slots.forEach((s) => s.venue && venues.set(s.venue.id, s.venue.name));
    exs.forEach((e) => e.newVenue && venues.set(e.newVenue.id, e.newVenue.name));
    const bySlot = new Map(slots.map((s) => [s.id, s]));
    return expand(slots as any, exs as any, from, to)
      .filter((o) => { const sem = bySlot.get(o.slotId)!.offering.semester; return o.date >= localDate(sem.startDate, tz) && o.date <= localDate(sem.endDate, tz); })
      .map((o) => {
        const s = bySlot.get(o.slotId)!;
        return { date: o.date, day: WEEKDAYS[dayOfWeek(o.date)], start: fromMinutes(o.startMinute), end: fromMinutes(o.endMinute), courseCode: s.offering.course.code, courseTitle: s.offering.course.title, venue: o.venueId ? venues.get(o.venueId) ?? null : null, classGroup: o.classGroup, status: o.status, note: o.note };
      });
  }

  async forStudent(userId: string, days?: number) {
    const st = await this.prisma.student.findUnique({ where: { userId } });
    if (!st) return [];
    const regs = await this.prisma.courseRegistration.findMany({ where: { studentId: st.id, status: 'REGISTERED' }, select: { offeringId: true } });
    return this.occurrences(st.institutionId, regs.map((r) => r.offeringId), days);
  }
  async forLecturer(userId: string, days?: number) {
    const l = await this.prisma.lecturer.findUnique({ where: { userId } });
    if (!l) return [];
    const a = await this.prisma.lecturerCourseAssignment.findMany({ where: { lecturerId: l.id, isActive: true }, select: { offeringId: true } });
    return this.occurrences(l.institutionId, a.map((x) => x.offeringId), days);
  }
}
