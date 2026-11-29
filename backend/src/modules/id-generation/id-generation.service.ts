import { BadRequestException, Injectable } from '@nestjs/common';
import { IdKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { formatId, yearKeyFor } from './format-id';

@Injectable()
export class IdGenerationService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  /** Must run inside the same transaction that creates the student/lecturer. */
  async generate(kind: IdKind, institutionId: string, tx: Prisma.TransactionClient): Promise<string> {
    const cfg = await tx.idGenerationConfig.findFirst({
      where: { institutionId, kind, isActive: true }, orderBy: { createdAt: 'desc' },
    });
    if (!cfg) throw new BadRequestException(`No active ID configuration for ${kind}`);
    const year = new Date().getFullYear(); // academic-session year source arrives with Phase 3
    const yearKey = yearKeyFor(cfg, year);

    // Single atomic statement: safe under concurrency, no number handed out twice.
    const rows = await tx.$queryRaw<{ lastValue: bigint }[]>`
      INSERT INTO "IdSequence" ("id","institutionId","kind","yearKey","lastValue","updatedAt")
      VALUES (gen_random_uuid(), ${institutionId}::uuid, ${kind}::"IdKind", ${yearKey}, 1, now())
      ON CONFLICT ("institutionId","kind","yearKey")
      DO UPDATE SET "lastValue" = "IdSequence"."lastValue" + 1, "updatedAt" = now()
      RETURNING "lastValue"`;
    const generatedId = formatId(cfg, year, rows[0].lastValue);

    await tx.idGenerationHistory.create({
      data: { institutionId, kind, generatedId, configId: cfg.id },
    });
    return generatedId;
  }

  getActiveConfigs(institutionId: string) {
    return this.prisma.idGenerationConfig.findMany({
      where: { institutionId, isActive: true }, orderBy: { kind: 'asc' },
    });
  }

  async preview(institutionId: string, kind: IdKind, cfg: { prefix: string; separator: string; yearFormat: any; sequenceLength: number }) {
    const year = new Date().getFullYear();
    const seq = await this.prisma.idSequence.findUnique({
      where: { institutionId_kind_yearKey: { institutionId, kind, yearKey: yearKeyFor(cfg, year) } },
    });
    const next = (seq?.lastValue ?? BigInt(0)) + BigInt(1);
    return { nextId: formatId(cfg, year, next) };
  }

  async updateConfig(actorUserId: string, institutionId: string, kind: IdKind, cfg: any, ip?: string) {
    return this.prisma.$transaction(async (tx) => {
      const old = await tx.idGenerationConfig.findFirst({ where: { institutionId, kind, isActive: true } });
      await tx.idGenerationConfig.updateMany({ where: { institutionId, kind, isActive: true }, data: { isActive: false } });
      const created = await tx.idGenerationConfig.create({
        data: { institutionId, kind, ...cfg, isActive: true, createdById: actorUserId },
      });
      await this.audit.log({
        institutionId, actorUserId, action: 'idconfig.update', entityType: 'IdGenerationConfig',
        entityId: created.id, before: old, after: created, ipAddress: ip,
      }, tx);
      return created;
    }, { timeout: 15000 });
  }
}
