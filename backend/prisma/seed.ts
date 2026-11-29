import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { PERMISSIONS } from '../src/common/permissions';

const prisma = new PrismaClient();

async function main() {
  const code = process.env.INSTITUTION_CODE;
  const adminEmail = (process.env.ADMIN_EMAIL || '').toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || '';
  if (!code || !adminEmail || adminPassword.length < 10) {
    throw new Error('Set INSTITUTION_CODE, ADMIN_EMAIL and ADMIN_PASSWORD (min 10 chars) in backend/.env');
  }

  const inst = await prisma.institution.upsert({
    where: { code },
    update: {},
    create: { code, name: process.env.INSTITUTION_NAME || code },
  });

  for (const key of PERMISSIONS) {
    await prisma.permission.upsert({ where: { key }, update: {}, create: { key } });
  }
  const role = await prisma.role.upsert({
    where: { institutionId_name: { institutionId: inst.id, name: 'SUPER_ADMIN' } },
    update: {},
    create: { institutionId: inst.id, name: 'SUPER_ADMIN', description: 'All permissions', isSystem: true },
  });
  // Drop permissions that no longer exist (for example the old, broader "academic.manage").
  const obsolete = await prisma.permission.findMany({ where: { key: { notIn: [...PERMISSIONS] } } });
  if (obsolete.length) {
    await prisma.rolePermission.deleteMany({ where: { permissionId: { in: obsolete.map((o) => o.id) } } });
    await prisma.permission.deleteMany({ where: { id: { in: obsolete.map((o) => o.id) } } });
  }
  const perms = await prisma.permission.findMany();
  await prisma.rolePermission.createMany({
    data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })), skipDuplicates: true,
  });

  // Placeholder defaults. Change them through PUT /admin/id-config/:kind.
  for (const [kind, prefix] of [['STUDENT', 'STU'], ['LECTURER', 'LEC']] as const) {
    const existing = await prisma.idGenerationConfig.findFirst({ where: { institutionId: inst.id, kind, isActive: true } });
    if (!existing) {
      await prisma.idGenerationConfig.create({
        data: { institutionId: inst.id, kind, prefix, separator: '-', yearFormat: 'YY', yearSource: 'CALENDAR_YEAR', sequenceLength: 6 },
      });
    }
  }

  const admin = await prisma.user.upsert({
    where: { institutionId_email: { institutionId: inst.id, email: adminEmail } },
    update: {},
    create: { institutionId: inst.id, email: adminEmail, passwordHash: await bcrypt.hash(adminPassword, 12), role: 'ADMIN', status: 'ACTIVE', mustChangePassword: true },
  });
  await prisma.userRoleAssignment.upsert({
    where: { userId_roleId: { userId: admin.id, roleId: role.id } },
    update: {}, create: { userId: admin.id, roleId: role.id },
  });
  // The scale the university stated: A from 70, B 60, C 50, D 45 (lowest pass), below 45 is F. Editable in the app.
  const hasScale = await prisma.gradingScale.findFirst({ where: { institutionId: inst.id, isActive: true } });
  if (!hasScale) {
    await prisma.gradingScale.create({
      data: {
        institutionId: inst.id, name: '5-point scale',
        bands: { create: [
          { grade: 'A', minScore: 70, points: 5, isPass: true }, { grade: 'B', minScore: 60, points: 4, isPass: true },
          { grade: 'C', minScore: 50, points: 3, isPass: true }, { grade: 'D', minScore: 45, points: 2, isPass: true },
          { grade: 'F', minScore: 0, points: 0, isPass: false },
        ] },
      },
    });
  }
  console.log(`Seed complete. Institution "${inst.name}", admin ${adminEmail}`);
}

/** Makes the audit log append-only inside the database itself: no UPDATE, DELETE or TRUNCATE. Safe to run repeatedly. */
async function protectAuditLog() {
  await prisma.$executeRawUnsafe(`CREATE OR REPLACE FUNCTION audit_log_protect() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'The audit log is append-only'; END; $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS audit_log_no_change ON "AuditLog"`);
  await prisma.$executeRawUnsafe(`CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION audit_log_protect()`);
  await prisma.$executeRawUnsafe(`DROP TRIGGER IF EXISTS audit_log_no_truncate ON "AuditLog"`);
  await prisma.$executeRawUnsafe(`CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON "AuditLog" FOR EACH STATEMENT EXECUTE FUNCTION audit_log_protect()`);
  console.log('Audit log is now protected against changes and deletion.');
}

main().then(protectAuditLog).catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
