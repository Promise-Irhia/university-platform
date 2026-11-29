// Emergency use, on the server only: clears two-step sign-in for one account.
// Usage (from the backend folder):  npx ts-node --transpile-only prisma/reset-mfa.ts someone@example.com
import { PrismaClient } from '@prisma/client';
import { AuditService } from '../src/modules/audit/audit.service';

const prisma = new PrismaClient();

async function main() {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!email) throw new Error('Give the account email: npx ts-node --transpile-only prisma/reset-mfa.ts someone@example.com');
  const user = await prisma.user.findFirst({ where: { email } });
  if (!user) throw new Error(`No account with email ${email}`);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: user.id }, data: { mfaEnabled: false, mfaSecretEnc: null, mfaLastStep: null, mfaEnrolledAt: null } });
    await tx.mfaRecoveryCode.deleteMany({ where: { userId: user.id } });
    await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
  });
  await new AuditService(prisma as any).log({ institutionId: user.institutionId, actorUserId: user.id, action: 'auth.mfa_reset_from_server_console', entityType: 'User', entityId: user.id, reason: 'Run on the server by someone with database access' });
  console.log(`Two-step sign-in cleared for ${email}. They will set it up again at their next sign-in.`);
}

main().catch((e) => { console.error(e.message || e); process.exit(1); }).finally(() => prisma.$disconnect());
