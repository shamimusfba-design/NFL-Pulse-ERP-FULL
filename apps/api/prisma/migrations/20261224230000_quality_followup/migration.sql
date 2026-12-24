-- Hour of a line check, lot size and written release of a final audit, follow-up of quality problems, and the limits.
ALTER TABLE "QualityCheck" ADD COLUMN "hour" INTEGER, ADD COLUMN "lotQty" INTEGER, ADD COLUMN "releasedAt" TIMESTAMP(3), ADD COLUMN "releaseNote" TEXT, ADD COLUMN "releasedByName" TEXT;

CREATE TABLE "QualityAction" (
  "id" TEXT NOT NULL,
  "refKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "problemDate" DATE NOT NULL,
  "styleId" TEXT,
  "lineId" TEXT,
  "lineName" TEXT,
  "cause" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "owner" TEXT NOT NULL,
  "dueDate" DATE NOT NULL,
  "doneAt" TIMESTAMP(3),
  "doneNote" TEXT,
  "doneByName" TEXT,
  "createdById" TEXT NOT NULL,
  "createdByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "QualityAction_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QualityAction_refKey_key" ON "QualityAction"("refKey");
CREATE INDEX "QualityAction_doneAt_problemDate_idx" ON "QualityAction"("doneAt", "problemDate");
CREATE INDEX "QualityAction_styleId_idx" ON "QualityAction"("styleId");
ALTER TABLE "QualityAction" ADD CONSTRAINT "QualityAction_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "QualitySetting" (
  "id" TEXT NOT NULL,
  "dhuLimit" DOUBLE PRECISION NOT NULL,
  "oqlLimit" DOUBLE PRECISION NOT NULL,
  "defects" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "QualitySetting_pkey" PRIMARY KEY ("id")
);
