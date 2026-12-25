-- The factory's own Excel reports, read into rows. Every kind keeps its newest file, a daily report keeps every day,
-- so the jobs can be put together again when only some of the reports are given.
CREATE TABLE "FactoryFile" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "part" TEXT NOT NULL DEFAULT '',
    "reportDate" TEXT NOT NULL DEFAULT '',
    "fileName" TEXT NOT NULL,
    "rows" INTEGER NOT NULL DEFAULT 0,
    "data" JSONB NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "uploadedByName" TEXT,
    CONSTRAINT "FactoryFile_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "FactoryFile_kind_part_key" ON "FactoryFile"("kind", "part");
