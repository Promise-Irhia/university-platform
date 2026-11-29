import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { stableStringify } from '../../common/stable-stringify';

export interface AuditEntry {
  institutionId: string;
  actorUserId?: string;
  actorName?: string;
  actorRole?: string;
  action: string;
  entityType?: string;
  entityId?: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
  ipAddress?: string;
  approvedById?: string;
  outcome?: string; // SUCCESS (default), DENIED, FAILED
}

const norm = (v: unknown) => (v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)));
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

// New fields are only hashed when they carry a value, so records written before this
// update still verify exactly as they did.
function payloadFor(e: any, createdAt: Date) {
  const p: Record<string, unknown> = {
    institutionId: e.institutionId, actorUserId: e.actorUserId ?? null, action: e.action,
    entityType: e.entityType ?? null, entityId: e.entityId ?? null,
    before: e.before ?? null, after: e.after ?? null, reason: e.reason ?? null,
    createdAt: createdAt.toISOString(),
  };
  if (e.actorName) p.actorName = e.actorName;
  if (e.actorRole) p.actorRole = e.actorRole;
  if (e.approvedById) p.approvedById = e.approvedById;
  if (e.outcome && e.outcome !== 'SUCCESS') p.outcome = e.outcome;
  return p;
}

@Injectable()
export class AuditService {
  constructor(private prisma: PrismaService) {}

  async log(entry: AuditEntry, tx?: Prisma.TransactionClient) {
    if (tx) return this.write(tx, entry);
    return this.prisma.$transaction((t) => this.write(t, entry), { timeout: 15000 });
  }

  /** Name and role of whoever acted, as they were at that moment. */
  private async whoIs(tx: Prisma.TransactionClient, userId: string) {
    const u = await tx.user.findUnique({
      where: { id: userId },
      select: {
        email: true, role: true,
        student: { select: { firstName: true, lastName: true } }, lecturer: { select: { firstName: true, lastName: true } },
        roleAssignments: { select: { role: { select: { name: true } } } },
      },
    });
    if (!u) return {};
    const name = u.student ? `${u.student.firstName} ${u.student.lastName}` : u.lecturer ? `${u.lecturer.firstName} ${u.lecturer.lastName}` : u.email;
    const role = u.role === 'ADMIN' ? (u.roleAssignments.map((a) => a.role.name).join(', ') || 'ADMIN') : u.role;
    return { actorName: name, actorRole: role };
  }

  private async write(tx: Prisma.TransactionClient, e: AuditEntry) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${e.institutionId}::text))`; // one writer at a time per institution
    const who = e.actorUserId && !e.actorName ? await this.whoIs(tx, e.actorUserId) : {};
    const actorName = e.actorName ?? (who as any).actorName;
    const actorRole = e.actorRole ?? (who as any).actorRole;
    const outcome = e.outcome ?? 'SUCCESS';
    const last = await tx.auditLog.findFirst({ where: { institutionId: e.institutionId }, orderBy: { seq: 'desc' }, select: { hash: true } });
    const createdAt = new Date();
    const before = norm(e.before);
    const after = norm(e.after);
    const prevHash = last?.hash ?? null;
    const hash = sha((prevHash ?? '') + stableStringify(payloadFor({ ...e, actorName, actorRole, outcome, before, after }, createdAt)));
    return tx.auditLog.create({
      data: {
        institutionId: e.institutionId, actorUserId: e.actorUserId, actorName, actorRole, action: e.action,
        entityType: e.entityType, entityId: e.entityId, reason: e.reason, ipAddress: e.ipAddress, approvedById: e.approvedById, outcome,
        before: before ?? undefined, after: after ?? undefined, prevHash, hash, createdAt,
      },
    });
  }

  list(institutionId: string, take = 50, skip = 0, outcome?: string) {
    return this.prisma.auditLog.findMany({ where: { institutionId, ...(outcome ? { outcome } : {}) }, orderBy: { seq: 'desc' }, take, skip });
  }

  async verifyChain(institutionId: string) {
    let prev: string | null = null;
    let checked = 0;
    let cursor: bigint | undefined;
    for (;;) {
      const rows = await this.prisma.auditLog.findMany({
        where: { institutionId, ...(cursor !== undefined ? { seq: { gt: cursor } } : {}) },
        orderBy: { seq: 'asc' }, take: 500,
      });
      if (rows.length === 0) break;
      for (const r of rows) {
        const expected = sha((prev ?? '') + stableStringify(payloadFor(r, r.createdAt)));
        if (r.prevHash !== prev || r.hash !== expected) return { valid: false, checked, brokenAtSeq: r.seq.toString() };
        prev = r.hash;
        checked++;
        cursor = r.seq;
      }
    }
    return { valid: true, checked };
  }
}
