-- Trims Store: a wrong line is taken back by a second one, corrected figures keep their old value, an import can be taken back.
ALTER TABLE "TrimsMovement" ADD COLUMN "reversesId" TEXT;
CREATE UNIQUE INDEX "TrimsMovement_reversesId_key" ON "TrimsMovement"("reversesId");
CREATE TABLE "TrimsEdit" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "jobId" TEXT,
    "itemId" TEXT,
    "jobNo" TEXT NOT NULL,
    "buyer" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "reason" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "revision" INTEGER NOT NULL,
    "sortNo" INTEGER NOT NULL,
    CONSTRAINT "TrimsEdit_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TrimsEdit_revision_sortNo_idx" ON "TrimsEdit"("revision", "sortNo");
CREATE INDEX "TrimsEdit_jobId_idx" ON "TrimsEdit"("jobId");
CREATE TABLE "TrimsImport" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "file" TEXT NOT NULL,
    "newJobs" INTEGER NOT NULL,
    "changedJobs" INTEGER NOT NULL,
    "jobs" JSONB,
    "takenBackAt" TIMESTAMP(3),
    "takenBackBy" TEXT,
    "reason" TEXT,
    "kept" TEXT[],
    "createdById" TEXT,
    "createdByName" TEXT,
    "revision" INTEGER NOT NULL,
    CONSTRAINT "TrimsImport_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TrimsImport_revision_idx" ON "TrimsImport"("revision");
