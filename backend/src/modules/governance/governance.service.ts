import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../../common/auth-user';
import { checkRolePermissionKeys, PERMISSION_INFO, SUPER_ONLY } from '../../common/permissions';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';

export type ApprovalAction = 'STUDENT_ACADEMIC_UPDATE' | 'CREDIT_OVERRIDE' | 'STUDENT_HISTORY_ADD' | 'RESULT_AMENDMENT';
type Handler = (actor: AuthUser, payload: any) => Promise<unknown>;

@Injectable()
export class GovernanceService {
  private handlers = new Map<string, Handler>();
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** Feature modules say how an approved request is carried out. */
  register(action: ApprovalAction, handler: Handler) { this.handlers.set(action, handler); }

  // ───────── who is the Super Admin ─────────
  async isSuper(userId: string) {
    return (await this.prisma.userRoleAssignment.count({ where: { userId, role: { name: 'SUPER_ADMIN' } } })) > 0;
  }
  activeSupers(institutionId: string) {
    return this.prisma.user.count({ where: { institutionId, role: 'ADMIN', status: 'ACTIVE', roleAssignments: { some: { role: { name: 'SUPER_ADMIN' } } } } });
  }
  private denied(actor: AuthUser, reason: string) {
    return this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'access.denied', entityType: 'Account', reason, outcome: 'DENIED' });
  }

  /** Administrators can only be managed by the Super Admin, and the last Super Admin is protected. */
  async assertMayManageAccount(actor: AuthUser, targetUserId: string, op: 'status' | 'reset', newStatus?: string) {
    const target = await this.prisma.user.findFirst({ where: { id: targetUserId, institutionId: actor.institutionId }, include: { roleAssignments: { include: { role: true } } } });
    if (!target) throw new NotFoundException();
    if (target.role === 'ADMIN') {
      if (!(await this.isSuper(actor.userId))) {
        await this.denied(actor, `Tried to ${op === 'reset' ? 'reset the password of' : 'change the status of'} administrator ${target.email}`);
        throw new ForbiddenException('Only the Super Admin can manage administrator accounts.');
      }
      const targetIsSuper = target.roleAssignments.some((a) => a.role.name === 'SUPER_ADMIN');
      if (targetIsSuper && op === 'status' && newStatus === 'SUSPENDED' && target.status === 'ACTIVE' && (await this.activeSupers(actor.institutionId)) <= 1) {
        throw new BadRequestException('This is the only active Super Admin, so the account cannot be suspended.');
      }
    }
    return target;
  }

  // ───────── approvals ─────────
  private async describe(action: ApprovalAction, payload: any): Promise<string> {
    const sid = payload.studentId ?? payload.dto?.studentId;
    const st = sid ? await this.prisma.student.findUnique({ where: { id: sid }, select: { firstName: true, lastName: true, universityId: true } }) : null;
    const who = st ? `${st.firstName} ${st.lastName} (${st.universityId})` : 'a student';
    if (action === 'STUDENT_ACADEMIC_UPDATE') {
      const d = payload.data ?? {};
      const parts: string[] = [];
      if (d.programmeId) parts.push(`programme to ${(await this.prisma.programme.findUnique({ where: { id: d.programmeId }, select: { name: true } }))?.name ?? 'unknown'}`);
      if (d.currentLevel) parts.push(`level to ${d.currentLevel}`);
      if (d.matricNumber) parts.push(`matric number to ${d.matricNumber}`);
      return `Change ${who}: ${parts.join(', ') || 'academic details'}`;
    }
    if (action === 'CREDIT_OVERRIDE') return `Raise the credit limit of ${who} to ${payload.dto?.maxCredits}${payload.dto?.validDays ? ` for ${payload.dto.validDays} days` : ''}`;
    if (action === 'RESULT_AMENDMENT') {
      const e = await this.prisma.resultEntry.findUnique({ where: { id: payload.entryId }, include: { student: true, sheet: { include: { offering: { include: { course: true } } } } } });
      const d = payload.data ?? {};
      return `Amend the published result of ${e ? `${e.student.firstName} ${e.student.lastName} (${e.student.universityId})` : 'a student'} in ${e?.sheet.offering.course.code ?? 'a course'}: ${d.ca !== undefined ? `CA ${d.ca}` : ''}${d.ca !== undefined && d.exam !== undefined ? ', ' : ''}${d.exam !== undefined ? `exam ${d.exam}` : ''}`;
    }
    const c = payload.data?.courseId ? await this.prisma.course.findUnique({ where: { id: payload.data.courseId }, select: { code: true } }) : null;
    return `Record ${c?.code ?? 'a course'} as ${payload.data?.outcome} (${payload.data?.sessionLabel}) for ${who}`;
  }

  /** The Super Admin acts directly. Anyone else files a request that the Super Admin decides. */
  async runOrRequest<T>(
    actor: AuthUser, req: { action: ApprovalAction; targetType: string; targetId?: string; payload: any; reason?: string }, exec: () => Promise<T>, ip?: string,
  ): Promise<T | { pendingApproval: true; requestId: string; message: string }> {
    if (await this.isSuper(actor.userId)) return exec();
    if (!req.reason?.trim()) throw new BadRequestException('Give a reason. This change needs the Super Admin\'s approval.');
    const summary = await this.describe(req.action, req.payload);
    const r = await this.prisma.$transaction(async (tx) => {
      const created = await tx.approvalRequest.create({
        data: { institutionId: actor.institutionId, requestedById: actor.userId, action: req.action, targetType: req.targetType, targetId: req.targetId, summary, payload: req.payload, reason: req.reason!.trim() },
      });
      await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'approval.requested', entityType: 'ApprovalRequest', entityId: created.id, after: { action: req.action, summary }, reason: req.reason!.trim(), ipAddress: ip }, tx);
      return created;
    }, { timeout: 20000 });
    return { pendingApproval: true, requestId: r.id, message: 'Sent to the Super Admin for approval. Nothing has changed yet.' };
  }

  async listApprovals(actor: AuthUser, status?: string) {
    const sup = await this.isSuper(actor.userId);
    const rows = await this.prisma.approvalRequest.findMany({
      where: { institutionId: actor.institutionId, ...(sup ? {} : { requestedById: actor.userId }), ...(status ? { status: status as any } : {}) },
      orderBy: { createdAt: 'desc' }, take: 100,
    });
    const ids = Array.from(new Set(rows.flatMap((r) => [r.requestedById, r.decidedById].filter(Boolean) as string[])));
    const users = await this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } });
    const mail = (id?: string | null) => users.find((u) => u.id === id)?.email ?? null;
    return rows.map((r) => ({
      id: r.id, action: r.action, summary: r.summary, reason: r.reason, status: r.status, createdAt: r.createdAt, decidedAt: r.decidedAt,
      decisionNote: r.decisionNote, resultNote: r.resultNote, requestedBy: mail(r.requestedById), decidedBy: mail(r.decidedById),
      canDecide: sup && r.status === 'PENDING' && r.requestedById !== actor.userId, mine: r.requestedById === actor.userId,
    }));
  }

  async decide(approver: AuthUser, id: string, approve: boolean, note: string | undefined, ip?: string) {
    const r = await this.prisma.approvalRequest.findFirst({ where: { id, institutionId: approver.institutionId } });
    if (!r) throw new NotFoundException('Request not found');
    if (r.status !== 'PENDING') throw new ConflictException('This request has already been decided.');
    if (r.requestedById === approver.userId) throw new ForbiddenException('You cannot approve your own request.');
    const decision = { decidedById: approver.userId, decidedAt: new Date(), decisionNote: note?.trim() || null };

    if (!approve) {
      const upd = await this.prisma.approvalRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'REJECTED', ...decision } });
      if (upd.count === 0) throw new ConflictException('This request has already been decided.');
      await this.audit.log({ institutionId: r.institutionId, actorUserId: approver.userId, action: 'approval.rejected', entityType: 'ApprovalRequest', entityId: id, after: { requestedBy: r.requestedById, action: r.action, summary: r.summary }, reason: note, ipAddress: ip });
      return { status: 'REJECTED' };
    }

    const handler = this.handlers.get(r.action);
    if (!handler) throw new BadRequestException('This kind of request cannot be carried out.');
    const claimed = await this.prisma.approvalRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'APPROVED', ...decision } }); // claim it so it can only run once
    if (claimed.count === 0) throw new ConflictException('This request has already been decided.');
    await this.audit.log({ institutionId: r.institutionId, actorUserId: approver.userId, action: 'approval.approved', entityType: 'ApprovalRequest', entityId: id, after: { requestedBy: r.requestedById, action: r.action, summary: r.summary }, reason: note, ipAddress: ip });
    const initiator: AuthUser = { userId: r.requestedById, institutionId: r.institutionId, role: 'ADMIN', sessionId: '' };
    try {
      await handler(initiator, r.payload);
    } catch (e: any) {
      await this.prisma.approvalRequest.update({ where: { id }, data: { status: 'FAILED', resultNote: String(e?.message ?? e).slice(0, 300) } });
      await this.audit.log({ institutionId: r.institutionId, actorUserId: r.requestedById, approvedById: approver.userId, action: 'approval.failed', entityType: 'ApprovalRequest', entityId: id, after: { action: r.action, error: String(e?.message ?? e).slice(0, 300) }, outcome: 'FAILED', ipAddress: ip });
      throw new BadRequestException(`Approved, but it could not be applied: ${e?.message ?? e}`);
    }
    await this.prisma.approvalRequest.update({ where: { id }, data: { resultNote: 'Applied' } });
    // Initiated by the requester, authorised by the approver, linked to the request.
    await this.audit.log({ institutionId: r.institutionId, actorUserId: r.requestedById, approvedById: approver.userId, action: 'approval.executed', entityType: 'ApprovalRequest', entityId: id, after: { action: r.action, summary: r.summary }, reason: r.reason, ipAddress: ip });
    return { status: 'APPROVED' };
  }

  async cancel(actor: AuthUser, id: string, ip?: string) {
    const r = await this.prisma.approvalRequest.findFirst({ where: { id, institutionId: actor.institutionId, requestedById: actor.userId } });
    if (!r) throw new NotFoundException('Request not found');
    const upd = await this.prisma.approvalRequest.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'CANCELLED' } });
    if (upd.count === 0) throw new ConflictException('This request has already been decided.');
    await this.audit.log({ institutionId: r.institutionId, actorUserId: actor.userId, action: 'approval.cancelled', entityType: 'ApprovalRequest', entityId: id, ipAddress: ip });
    return { status: 'CANCELLED' };
  }

  // ───────── roles and permissions ─────────
  permissionInfo() { return PERMISSION_INFO.map((p) => ({ ...p, superOnly: SUPER_ONLY.includes(p.key) })); }

  async listRoles(institutionId: string) {
    const roles = await this.prisma.role.findMany({
      where: { institutionId }, orderBy: { createdAt: 'asc' },
      include: { permissions: { include: { permission: true } }, _count: { select: { assignments: true } } },
    });
    return roles.map((r) => ({ id: r.id, name: r.name, description: r.description, isSystem: r.isSystem, members: r._count.assignments, permissions: r.permissions.map((p) => p.permission.key).sort() }));
  }

  private async setKeys(tx: Prisma.TransactionClient, roleId: string, keys: string[]) {
    const perms = await tx.permission.findMany({ where: { key: { in: keys } } });
    if (perms.length !== keys.length) throw new BadRequestException('Some permissions do not exist. Run: npm run seed');
    await tx.rolePermission.deleteMany({ where: { roleId } });
    if (perms.length) await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId, permissionId: p.id })) });
  }

  async createRole(actor: AuthUser, name: string, description: string | undefined, keys: string[], ip?: string) {
    const clean = name.trim();
    if (clean.toUpperCase() === 'SUPER_ADMIN') throw new BadRequestException('That name is reserved.');
    const unique = Array.from(new Set(keys));
    const err = checkRolePermissionKeys(unique);
    if (err) throw new BadRequestException(err);
    try {
      return await this.prisma.$transaction(async (tx) => {
        const role = await tx.role.create({ data: { institutionId: actor.institutionId, name: clean, description: description?.trim() || null } });
        await this.setKeys(tx, role.id, unique);
        await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'role.create', entityType: 'Role', entityId: role.id, after: { name: clean, permissions: unique }, ipAddress: ip }, tx);
        return { id: role.id };
      }, { timeout: 20000 });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('A role with that name already exists.');
      throw e;
    }
  }

  async setRolePermissions(actor: AuthUser, roleId: string, keys: string[], ip?: string) {
    const role = await this.prisma.role.findFirst({ where: { id: roleId, institutionId: actor.institutionId }, include: { permissions: { include: { permission: true } } } });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem) throw new ForbiddenException('The Super Admin role cannot be changed.');
    const unique = Array.from(new Set(keys));
    const err = checkRolePermissionKeys(unique);
    if (err) throw new BadRequestException(err);
    await this.prisma.$transaction(async (tx) => {
      await this.setKeys(tx, roleId, unique);
      await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'role.permissions_change', entityType: 'Role', entityId: roleId, before: { permissions: role.permissions.map((p) => p.permission.key).sort() }, after: { permissions: [...unique].sort() }, ipAddress: ip }, tx);
    }, { timeout: 20000 });
    return { ok: true };
  }

  async deleteRole(actor: AuthUser, roleId: string, ip?: string) {
    const role = await this.prisma.role.findFirst({ where: { id: roleId, institutionId: actor.institutionId }, include: { _count: { select: { assignments: true } } } });
    if (!role) throw new NotFoundException('Role not found');
    if (role.isSystem) throw new ForbiddenException('The Super Admin role cannot be deleted.');
    if (role._count.assignments > 0) throw new BadRequestException('Remove this role from its administrators first.');
    await this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId } });
      await tx.role.delete({ where: { id: roleId } });
      await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'role.delete', entityType: 'Role', entityId: roleId, before: { name: role.name }, ipAddress: ip }, tx);
    });
    return { ok: true };
  }

  async setAdminRoles(actor: AuthUser, adminUserId: string, roleIds: string[], ip?: string) {
    if (adminUserId === actor.userId) throw new ForbiddenException('You cannot change your own roles.');
    const admin = await this.prisma.user.findFirst({ where: { id: adminUserId, institutionId: actor.institutionId, role: 'ADMIN' }, include: { roleAssignments: { include: { role: true } } } });
    if (!admin) throw new NotFoundException('Administrator not found');
    const ids = Array.from(new Set(roleIds));
    const roles = await this.prisma.role.findMany({ where: { id: { in: ids }, institutionId: actor.institutionId } });
    if (roles.length !== ids.length) throw new BadRequestException('Unknown role.');
    const wasSuper = admin.roleAssignments.some((a) => a.role.name === 'SUPER_ADMIN');
    const willBeSuper = roles.some((r) => r.name === 'SUPER_ADMIN');
    if (wasSuper && !willBeSuper && admin.status === 'ACTIVE' && (await this.activeSupers(actor.institutionId)) <= 1) {
      throw new BadRequestException('This is the only active Super Admin, so the role cannot be removed.');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.userRoleAssignment.deleteMany({ where: { userId: adminUserId } });
      await tx.userRoleAssignment.createMany({ data: roles.map((r) => ({ userId: adminUserId, roleId: r.id, assignedBy: actor.userId })) });
      await tx.session.updateMany({ where: { userId: adminUserId, revokedAt: null }, data: { revokedAt: new Date() } }); // new rights apply from the next sign-in
      await this.audit.log({ institutionId: actor.institutionId, actorUserId: actor.userId, action: 'admin.roles_change', entityType: 'User', entityId: adminUserId, before: { roles: admin.roleAssignments.map((a) => a.role.name) }, after: { roles: roles.map((r) => r.name) }, ipAddress: ip }, tx);
    }, { timeout: 20000 });
    return { ok: true };
  }
}
