-- What the floor enters in NFL Live, as it stands there, and how far it was read. The ERP's own tables are filled from it.
CREATE TABLE "LiveEntry" (
    "id" TEXT NOT NULL,
    "collection" TEXT NOT NULL,
    "workDate" DATE NOT NULL,
    "unit" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "jobText" TEXT,
    "styleId" TEXT,
    "state" TEXT NOT NULL DEFAULT 'NEW',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "LiveEntry_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "LiveEntry_workDate_unit_idx" ON "LiveEntry"("workDate", "unit");
CREATE INDEX "LiveEntry_state_workDate_idx" ON "LiveEntry"("state", "workDate");

CREATE TABLE "LiveFeed" (
    "id" TEXT NOT NULL,
    "cursors" JSONB NOT NULL DEFAULT '{}',
    "sections" JSONB NOT NULL DEFAULT '{}',
    "off" JSONB NOT NULL DEFAULT '[]',
    "jobs" JSONB NOT NULL DEFAULT '{}',
    "readDays" JSONB NOT NULL DEFAULT '{}',
    "reads" INTEGER NOT NULL DEFAULT 0,
    "readsOn" TEXT,
    "lastRunAt" TIMESTAMP(3),
    "lastOkAt" TIMESTAMP(3),
    "lastError" TEXT,
    CONSTRAINT "LiveFeed_pkey" PRIMARY KEY ("id")
);
