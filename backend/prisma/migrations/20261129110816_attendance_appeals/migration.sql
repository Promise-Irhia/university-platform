-- CreateEnum
CREATE TYPE "AppealStatus" AS ENUM ('PENDING', 'ACCEPTED', 'DECLINED');

-- CreateTable
CREATE TABLE "AttendanceAppeal" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "studentId" UUID NOT NULL,
    "recordId" UUID NOT NULL,
    "fromStatus" TEXT NOT NULL,
    "requestedStatus" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "AppealStatus" NOT NULL DEFAULT 'PENDING',
    "response" TEXT,
    "finalStatus" TEXT,
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceAppeal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AttendanceAppeal_recordId_key" ON "AttendanceAppeal"("recordId");

-- CreateIndex
CREATE INDEX "AttendanceAppeal_sessionId_status_idx" ON "AttendanceAppeal"("sessionId", "status");

-- CreateIndex
CREATE INDEX "AttendanceAppeal_studentId_idx" ON "AttendanceAppeal"("studentId");

-- AddForeignKey
ALTER TABLE "AttendanceAppeal" ADD CONSTRAINT "AttendanceAppeal_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceAppeal" ADD CONSTRAINT "AttendanceAppeal_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "AttendanceSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceAppeal" ADD CONSTRAINT "AttendanceAppeal_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "Student"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AttendanceAppeal" ADD CONSTRAINT "AttendanceAppeal_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "AttendanceRecord"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
