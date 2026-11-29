// Needs a real database (uses DATABASE_URL). Run with: npm run test:db
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { IdGenerationService } from './id-generation.service';

jest.setTimeout(60000);

describe('ID generation under concurrency (database)', () => {
  const prisma = new PrismaService();
  const ids = new IdGenerationService(prisma, new AuditService(prisma));
  let institutionId: string;

  beforeAll(async () => {
    await prisma.$connect();
    const inst = await prisma.institution.create({ data: { name: 'Test', code: 'T' + Date.now() } });
    institutionId = inst.id;
    await prisma.idGenerationConfig.create({
      data: { institutionId, kind: 'STUDENT', prefix: 'T', separator: '-', yearFormat: 'YY', yearSource: 'CALENDAR_YEAR', sequenceLength: 6 },
    });
  });

  afterAll(async () => {
    await prisma.idGenerationHistory.deleteMany({ where: { institutionId } });
    await prisma.idSequence.deleteMany({ where: { institutionId } });
    await prisma.idGenerationConfig.deleteMany({ where: { institutionId } });
    await prisma.institution.delete({ where: { id: institutionId } });
    await prisma.$disconnect();
  });

  it('issues 48 unique IDs (6 rounds of 8 parallel transactions)', async () => {
    const results: string[] = [];
    for (let r = 0; r < 6; r++) {
      const batch = await Promise.all(
        Array.from({ length: 8 }, () => prisma.$transaction((tx) => ids.generate('STUDENT', institutionId, tx), { maxWait: 30000, timeout: 30000 })),
      );
      results.push(...batch);
    }
    expect(new Set(results).size).toBe(48);
  }, 60000);
});
