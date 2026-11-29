import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { AuthUser } from '../../common/auth-user';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { GovernanceService } from '../governance/governance.service';
import { IdGenerationService } from '../id-generation/id-generation.service';
import { CreateLecturerDto, SetUserStatusDto } from './dto/people.dto';

@Injectable()
export class PeopleService {
  constructor(private prisma: PrismaService, private ids: IdGenerationService, private audit: AuditService, private gov: GovernanceService) {}

  listStudents(institutionId: string, search?: string, page = 1) {
    const where: Prisma.StudentWhereInput = { institutionId, ...(search ? { OR: [
      { firstName: { contains: search, mode: 'insensitive' } }, { lastName: { contains: search, mode: 'insensitive' } },
      { universityId: { contains: search, mode: 'insensitive' } }, { matricNumber: { contains: search, mode: 'insensitive' } },
    ] } : {}) };
    return this.prisma.student.findMany({
      where, include: { user: { select: { email: true, status: true } } },
      orderBy: { createdAt: 'desc' }, take: 50, skip: (Math.max(page, 1) - 1) * 50,
    });
  }

  listLecturers(institutionId: string, page = 1) {
    return this.prisma.lecturer.findMany({
      where: { institutionId }, include: { user: { select: { email: true, status: true } }, department: true },
      orderBy: { createdAt: 'desc' }, take: 50, skip: (Math.max(page, 1) - 1) * 50,
    });
  }

  async createLecturer(actor: AuthUser, dto: CreateLecturerDto, ip?: string) {
    if (dto.departmentId) {
      const d = await this.prisma.department.findFirst({ where: { id: dto.departmentId, institutionId: actor.institutionId } });
      if (!d) throw new BadRequestException('Unknown department');
    }
    const temporaryPassword = randomBytes(9).toString('base64url');
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    try {
      const lecturer = await this.prisma.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { institutionId: actor.institutionId, email: dto.email, passwordHash, role: 'LECTURER', status: 'ACTIVE', mustChangePassword: true } });
        const universityId = await this.ids.generate('LECTURER', actor.institutionId, tx);
        const l = await tx.lecturer.create({
          data: { institutionId: actor.institutionId, userId: user.id, universityId, staffNumber: dto.staffNumber, firstName: dto.firstName, lastName: dto.lastName, departmentId: dto.departmentId },
        });
        await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'lecturer.create', entityType: 'Lecturer', entityId: l.id, after: { universityId, email: dto.email }, ipAddress: ip }, tx);
        return l;
      }, { timeout: 15000 });
      // Shown once. A forced-change-on-first-login flag is not implemented yet.
      return { lecturer, temporaryPassword };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Email or staff number already in use');
      throw e;
    }
  }

  async setUserStatus(actor: AuthUser, userId: string, dto: SetUserStatusDto, ip?: string) {
    if (userId === actor.userId) throw new ForbiddenException('You cannot change your own status');
    const user = await this.gov.assertMayManageAccount(actor, userId, 'status', dto.status);
    return this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({ where: { id: userId }, data: { status: dto.status }, select: { id: true, email: true, status: true } });
      if (dto.status === 'SUSPENDED') await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({
        institutionId: actor.institutionId, actorUserId: actor.userId,
        action: dto.status === 'SUSPENDED' ? 'user.suspend' : 'user.reactivate',
        entityType: 'User', entityId: userId, before: { status: user.status }, after: { status: dto.status }, reason: dto.reason, ipAddress: ip,
      }, tx);
      return updated;
    }, { timeout: 15000 });
  }
}
