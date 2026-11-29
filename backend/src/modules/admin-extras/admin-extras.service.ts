import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import { AuthUser } from '../../common/auth-user';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { GovernanceService } from '../governance/governance.service';

@Injectable()
export class AdminExtrasService {
  constructor(private prisma: PrismaService, private audit: AuditService, private gov: GovernanceService) {}

  async listAdmins(institutionId: string) {
    const users = await this.prisma.user.findMany({
      where: { institutionId, role: 'ADMIN' }, orderBy: { createdAt: 'asc' },
      select: { id: true, email: true, status: true, lastLoginAt: true, roleAssignments: { select: { role: { select: { id: true, name: true } } } } },
    });
    return users.map((u) => ({ id: u.id, email: u.email, status: u.status, lastLoginAt: u.lastLoginAt, roles: u.roleAssignments.map((r) => ({ id: r.role.id, name: r.role.name })) }));
  }

  async createAdmin(actor: AuthUser, email: string, roleIds: string[], ip?: string) {
    const ids = Array.from(new Set(roleIds));
    const roles = await this.prisma.role.findMany({ where: { id: { in: ids }, institutionId: actor.institutionId } });
    if (roles.length !== ids.length) throw new BadRequestException('Unknown role.');
    const temporaryPassword = randomBytes(9).toString('base64url');
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    try {
      await this.prisma.$transaction(async (tx) => {
        const u = await tx.user.create({ data: { institutionId: actor.institutionId, email, passwordHash, role: 'ADMIN', status: 'ACTIVE', mustChangePassword: true } });
        await tx.userRoleAssignment.createMany({ data: roles.map((r) => ({ userId: u.id, roleId: r.id, assignedBy: actor.userId })) });
        await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'admin.create', entityType: 'User', entityId: u.id, after: { email, roles: roles.map((r) => r.name) }, ipAddress: ip }, tx);
      }, { timeout: 20000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('That email is already in use.');
      throw e;
    }
    return { email, temporaryPassword }; // shown once
  }

  async resetPassword(actor: AuthUser, userId: string, ip?: string) {
    if (userId === actor.userId) throw new ForbiddenException('Use "forgot password" for your own account.');
    const user = await this.gov.assertMayManageAccount(actor, userId, 'reset');
    const temporaryPassword = randomBytes(9).toString('base64url');
    const passwordHash = await bcrypt.hash(temporaryPassword, 12);
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { passwordHash, failedLogins: 0, lockedUntil: null, mustChangePassword: true } });
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }); // signs them out everywhere
      await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'user.password_reset_by_admin', entityType: 'User', entityId: userId, ipAddress: ip }, tx);
    }, { timeout: 20000 });
    return { email: user.email, temporaryPassword };
  }

  /** For someone who lost their phone and recovery codes. They set it up again at their next sign-in. */
  async resetMfa(actor: AuthUser, userId: string, ip?: string) {
    const target = await this.gov.assertMayManageAccount(actor, userId, 'reset');
    if (target.role === 'STUDENT') throw new BadRequestException('Students do not use two-step sign-in.');
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: userId }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaLastStep: null, mfaEnrolledAt: null } });
      await tx.mfaRecoveryCode.deleteMany({ where: { userId } });
      await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'auth.mfa_reset', entityType: 'User', entityId: userId, before: { mfaEnabled: target.mfaEnabled }, after: { mfaEnabled: false }, ipAddress: ip }, tx);
    }, { timeout: 20000 });
    return { ok: true };
  }

  async student(institutionId: string, id: string) {
    const s = await this.prisma.student.findFirst({
      where: { id, institutionId },
      include: {
        programme: { select: { id: true, name: true, code: true } }, user: { select: { id: true, email: true, status: true } },
        courseHistory: { orderBy: { createdAt: 'desc' }, take: 50, include: { course: { select: { code: true, title: true } } } },
      },
    });
    if (!s) throw new NotFoundException('Student not found');
    return {
      id: s.id, userId: s.userId, universityId: s.universityId, matricNumber: s.matricNumber, name: `${s.firstName} ${s.lastName}`, currentLevel: s.currentLevel,
      status: s.status, programme: s.programme, email: s.user.email, accountStatus: s.user.status,
      history: s.courseHistory.map((h) => ({ id: h.id, code: h.course.code, title: h.course.title, outcome: h.outcome, sessionLabel: h.sessionLabel })),
    };
  }
}
