-- CreateEnum
CREATE TYPE "TimetableKind" AS ENUM ('ACADEMIC', 'EXAM');

-- CreateEnum
CREATE TYPE "TimetableStatus" AS ENUM ('DRAFT', 'REVIEW', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'REJECTED', 'SUPERSEDED');

-- CreateEnum
CREATE TYPE "CorrectionKind" AS ENUM ('CORRECTION', 'CONFLICT');

-- CreateEnum
CREATE TYPE "CorrectionStatus" AS ENUM ('OPEN', 'ADDRESSED', 'DECLINED');

-- CreateTable
CREATE TABLE "TimetablePlan" (
    "id" UUID NOT NULL,
    "institutionId" UUID NOT NULL,
    "kind" "TimetableKind" NOT NULL,
    "semesterId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimetablePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableVersion" (
    "id" UUID NOT NULL,
    "planId" UUID NOT NULL,
    "versionNo" INTEGER NOT NULL,
    "status" "TimetableStatus" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT,
    "changeSummary" JSONB,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "reviewSentById" UUID,
    "reviewSentAt" TIMESTAMP(3),
    "submittedById" UUID,
    "submittedAt" TIMESTAMP(3),
    "decidedById" UUID,
    "decidedAt" TIMESTAMP(3),
    "decisionNote" TEXT,
    "publishedById" UUID,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "TimetableVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableEntry" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "offeringId" UUID NOT NULL,
    "dayOfWeek" INTEGER,
    "date" TEXT,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,
    "venueId" UUID,
    "studentGroup" TEXT,
    "notes" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "TimetableEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableEntryStaff" (
    "entryId" UUID NOT NULL,
    "lecturerId" UUID NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'INVIGILATOR',

    CONSTRAINT "TimetableEntryStaff_pkey" PRIMARY KEY ("entryId","lecturerId")
);

-- CreateTable
CREATE TABLE "TimetableDocument" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "fileId" UUID NOT NULL,
    "uploadedById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimetableDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableCorrection" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "lecturerId" UUID NOT NULL,
    "entryId" UUID,
    "kind" "CorrectionKind" NOT NULL,
    "message" TEXT NOT NULL,
    "status" "CorrectionStatus" NOT NULL DEFAULT 'OPEN',
    "response" TEXT,
    "respondedById" UUID,
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimetableCorrection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimetableOverride" (
    "id" UUID NOT NULL,
    "versionId" UUID NOT NULL,
    "conflictKey" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "overriddenById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimetableOverride_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TimetablePlan_semesterId_kind_key" ON "TimetablePlan"("semesterId", "kind");

-- CreateIndex
CREATE INDEX "TimetableVersion_planId_status_idx" ON "TimetableVersion"("planId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TimetableVersion_planId_versionNo_key" ON "TimetableVersion"("planId", "versionNo");

-- CreateIndex
CREATE INDEX "TimetableEntry_versionId_idx" ON "TimetableEntry"("versionId");

-- CreateIndex
CREATE INDEX "TimetableDocument_versionId_idx" ON "TimetableDocument"("versionId");

-- CreateIndex
CREATE INDEX "TimetableCorrection_versionId_status_idx" ON "TimetableCorrection"("versionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "TimetableOverride_versionId_conflictKey_key" ON "TimetableOverride"("versionId", "conflictKey");

-- AddForeignKey
ALTER TABLE "TimetablePlan" ADD CONSTRAINT "TimetablePlan_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetablePlan" ADD CONSTRAINT "TimetablePlan_semesterId_fkey" FOREIGN KEY ("semesterId") REFERENCES "Semester"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableVersion" ADD CONSTRAINT "TimetableVersion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TimetablePlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEntry" ADD CONSTRAINT "TimetableEntry_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TimetableVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEntry" ADD CONSTRAINT "TimetableEntry_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "CourseOffering"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEntry" ADD CONSTRAINT "TimetableEntry_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "Venue"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEntryStaff" ADD CONSTRAINT "TimetableEntryStaff_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "TimetableEntry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableEntryStaff" ADD CONSTRAINT "TimetableEntryStaff_lecturerId_fkey" FOREIGN KEY ("lecturerId") REFERENCES "Lecturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableDocument" ADD CONSTRAINT "TimetableDocument_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TimetableVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableDocument" ADD CONSTRAINT "TimetableDocument_fileId_fkey" FOREIGN KEY ("fileId") REFERENCES "StoredFile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableCorrection" ADD CONSTRAINT "TimetableCorrection_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TimetableVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableCorrection" ADD CONSTRAINT "TimetableCorrection_lecturerId_fkey" FOREIGN KEY ("lecturerId") REFERENCES "Lecturer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TimetableOverride" ADD CONSTRAINT "TimetableOverride_versionId_fkey" FOREIGN KEY ("versionId") REFERENCES "TimetableVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
