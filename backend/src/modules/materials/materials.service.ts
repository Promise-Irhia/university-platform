import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FilesService, UploadedFileLike } from '../assignments/files.service';
import { NotificationsService } from '../notifications/notifications.service';
import { CreateMaterialDto, UpdateMaterialDto } from './materials.dto';

/** Only web links (http or https) are allowed. Nothing that runs code. */
export function safeUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null;
  } catch { return null; }
}

@Injectable()
export class MaterialsService {
  constructor(private prisma: PrismaService, private audit: AuditService, private files: FilesService, private notify: NotificationsService) {}

  private async lecturerOf(userId: string) {
    const l = await this.prisma.lecturer.findUnique({ where: { userId } });
    if (!l) throw new ForbiddenException('Lecturer profile not found');
    return l;
  }
  private async assertTeaches(lecturerId: string, offeringId: string) {
    const a = await this.prisma.lecturerCourseAssignment.findFirst({ where: { lecturerId, offeringId, isActive: true } });
    if (!a) throw new ForbiddenException('You are not assigned to this course.');
  }
  private view(m: any, baseUrl: string) {
    return {
      id: m.id, title: m.title, description: m.description, kind: m.kind, createdAt: m.createdAt,
      url: m.kind === 'FILE' && m.file ? this.files.link(baseUrl, m.file) : m.url,
      fileName: m.file?.originalName ?? null, size: m.file?.sizeBytes ?? null,
    };
  }

  async create(userId: string, dto: CreateMaterialDto, file: UploadedFileLike | undefined, baseUrl: string, ip?: string) {
    const lecturer = await this.lecturerOf(userId);
    await this.assertTeaches(lecturer.id, dto.offeringId);
    const hasUrl = !!dto.url?.trim();
    if (!!file === hasUrl) throw new BadRequestException('Add either a file or a web link, not both and not neither.');
    let url: string | null = null;
    if (hasUrl) { url = safeUrl(dto.url!); if (!url) throw new BadRequestException('Use a web link that starts with http:// or https://'); }
    const stored = file ? await this.files.save(lecturer.institutionId, userId, `materials/${dto.offeringId}`, file) : null;
    const offering = await this.prisma.courseOffering.findUnique({ where: { id: dto.offeringId }, include: { course: true } });
    const m = await this.prisma.material.create({
      data: { institutionId: lecturer.institutionId, offeringId: dto.offeringId, lecturerId: lecturer.id, title: dto.title.trim(), description: dto.description?.trim() || null, kind: stored ? 'FILE' : 'LINK', fileId: stored?.id, url },
      include: { file: true },
    });
    await this.audit.log({ institutionId: lecturer.institutionId, actorUserId: userId, action: 'material.publish', entityType: 'Material', entityId: m.id, after: { course: offering!.course.code, title: m.title, kind: m.kind, sha256: stored?.sha256 }, ipAddress: ip });
    await this.notify.notifyOffering(lecturer.institutionId, dto.offeringId, { type: 'MATERIAL', title: `New material: ${offering!.course.code}`, body: m.title }, { students: true, lecturers: false });
    return this.view(m, baseUrl);
  }

  async listMine(userId: string, offeringId: string, baseUrl: string) {
    const lecturer = await this.lecturerOf(userId);
    await this.assertTeaches(lecturer.id, offeringId);
    const rows = await this.prisma.material.findMany({ where: { offeringId, isArchived: false }, orderBy: { createdAt: 'desc' }, include: { file: true } });
    return rows.map((m) => this.view(m, baseUrl));
  }

  private async own(userId: string, id: string) {
    const lecturer = await this.lecturerOf(userId);
    const m = await this.prisma.material.findFirst({ where: { id, institutionId: lecturer.institutionId } });
    if (!m) throw new NotFoundException('Material not found');
    await this.assertTeaches(lecturer.id, m.offeringId);
    return { lecturer, m };
  }

  async update(userId: string, id: string, dto: UpdateMaterialDto, ip?: string) {
    const { lecturer, m } = await this.own(userId, id);
    await this.prisma.material.update({ where: { id }, data: { ...(dto.title ? { title: dto.title.trim() } : {}), ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}) } });
    await this.audit.log({ institutionId: lecturer.institutionId, actorUserId: userId, action: 'material.edit', entityType: 'Material', entityId: id, before: { title: m.title }, after: { title: dto.title ?? m.title }, ipAddress: ip });
    return { ok: true };
  }

  async archive(userId: string, id: string, ip?: string) {
    const { lecturer } = await this.own(userId, id);
    await this.prisma.material.update({ where: { id }, data: { isArchived: true } });
    await this.audit.log({ institutionId: lecturer.institutionId, actorUserId: userId, action: 'material.archive', entityType: 'Material', entityId: id, ipAddress: ip });
    return { ok: true };
  }

  /** Only students registered for the course see its materials. */
  async forStudent(userId: string, baseUrl: string) {
    const st = await this.prisma.student.findUnique({ where: { userId } });
    if (!st) throw new ForbiddenException('Student profile not found');
    const regs = await this.prisma.courseRegistration.findMany({ where: { studentId: st.id, status: 'REGISTERED' }, include: { offering: { include: { course: true } } } });
    const rows = await this.prisma.material.findMany({ where: { offeringId: { in: regs.map((r) => r.offeringId) }, isArchived: false }, orderBy: { createdAt: 'desc' }, include: { file: true } });
    return regs.map((r) => ({
      offeringId: r.offeringId, code: r.offering.course.code, title: r.offering.course.title,
      materials: rows.filter((m) => m.offeringId === r.offeringId).map((m) => this.view(m, baseUrl)),
    }));
  }
}
