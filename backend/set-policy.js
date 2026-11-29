try { require('dotenv').config(); } catch (e) {}
const { PrismaClient } = require('@prisma/client');
(async () => {
  const p = new PrismaClient();
  const lec = Number(process.argv[2]), stu = Number(process.argv[3]);
  const inst = await p.institution.findFirst();
  const settings = inst.settings || {};
  settings.attendancePolicy = { ...(settings.attendancePolicy || {}), maxLecturerAccuracyM: lec, maxStudentAccuracyM: stu };
  await p.institution.update({ where: { id: inst.id }, data: { settings } });
  console.log('Saved:', JSON.stringify(settings.attendancePolicy));
  await p.$disconnect();
})();
