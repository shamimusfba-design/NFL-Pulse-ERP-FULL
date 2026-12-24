-- Every machine that breaks down: who reported it, who repaired it and how long both took.
CREATE TABLE "MachineBreakdown" (
  "id" TEXT NOT NULL, "machineId" TEXT NOT NULL, "machineNo" TEXT, "floor" TEXT NOT NULL, "lineCode" TEXT, "problem" TEXT NOT NULL,
  "reportedAt" TIMESTAMPTZ(3) NOT NULL, "reportedById" TEXT NOT NULL, "reportedByName" TEXT,
  "mechanic" TEXT, "startedAt" TIMESTAMPTZ(3), "fixedAt" TIMESTAMPTZ(3), "work" TEXT, "parts" TEXT, "stopMinutes" INTEGER, "people" INTEGER, "nptId" TEXT,
  "cancelledAt" TIMESTAMPTZ(3), "cancelReason" TEXT, "updatedByName" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MachineBreakdown_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MachineBreakdown_times" CHECK ("startedAt" >= "reportedAt" AND ("fixedAt" IS NULL OR "fixedAt" >= "startedAt"))
);
CREATE INDEX "MachineBreakdown_machineId_idx" ON "MachineBreakdown"("machineId");
CREATE INDEX "MachineBreakdown_reportedAt_idx" ON "MachineBreakdown"("reportedAt");
CREATE INDEX "MachineBreakdown_open_idx" ON "MachineBreakdown"("reportedAt") WHERE "fixedAt" IS NULL AND "cancelledAt" IS NULL;
ALTER TABLE "MachineBreakdown" ADD CONSTRAINT "MachineBreakdown_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "MaintenanceMachine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
