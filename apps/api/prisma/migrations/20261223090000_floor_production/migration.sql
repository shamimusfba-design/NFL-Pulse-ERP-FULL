-- CreateTable
CREATE TABLE "ProductionEntry" (
    "id" TEXT NOT NULL,
    "entryDate" DATE NOT NULL,
    "process" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "rejectQty" INTEGER NOT NULL DEFAULT 0,
    "sizes" JSONB,
    "lineId" TEXT,
    "lineName" TEXT,
    "hour" INTEGER,
    "party" TEXT,
    "challanNo" TEXT,
    "remarks" TEXT,
    "reversalOfId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProductionEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "QualityCheck" (
    "id" TEXT NOT NULL,
    "checkDate" DATE NOT NULL,
    "checkType" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "color" TEXT,
    "lineId" TEXT,
    "lineName" TEXT,
    "checkedQty" INTEGER NOT NULL,
    "defectiveQty" INTEGER NOT NULL,
    "totalDefects" INTEGER NOT NULL,
    "defects" JSONB NOT NULL,
    "result" TEXT,
    "remarks" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QualityCheck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanningRecord" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "recordKey" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedById" TEXT NOT NULL,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PlanningRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProductionEntry_reversalOfId_key" ON "ProductionEntry"("reversalOfId");

-- CreateIndex
CREATE INDEX "ProductionEntry_styleId_color_process_idx" ON "ProductionEntry"("styleId", "color", "process");

-- CreateIndex
CREATE INDEX "ProductionEntry_process_entryDate_idx" ON "ProductionEntry"("process", "entryDate");

-- CreateIndex
CREATE INDEX "ProductionEntry_entryDate_lineId_idx" ON "ProductionEntry"("entryDate", "lineId");

-- CreateIndex
CREATE INDEX "QualityCheck_checkDate_checkType_idx" ON "QualityCheck"("checkDate", "checkType");

-- CreateIndex
CREATE INDEX "QualityCheck_styleId_idx" ON "QualityCheck"("styleId");

-- CreateIndex
CREATE INDEX "PlanningRecord_styleId_idx" ON "PlanningRecord"("styleId");

-- CreateIndex
CREATE UNIQUE INDEX "PlanningRecord_kind_recordKey_key" ON "PlanningRecord"("kind", "recordKey");

-- AddForeignKey
ALTER TABLE "ProductionEntry" ADD CONSTRAINT "ProductionEntry_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "QualityCheck" ADD CONSTRAINT "QualityCheck_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanningRecord" ADD CONSTRAINT "PlanningRecord_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Quantities can only be negative on a reversal row
ALTER TABLE "ProductionEntry" ADD CONSTRAINT "ProductionEntry_qty_sign" CHECK (
  ("reversalOfId" IS NULL AND "qty" >= 0 AND "rejectQty" >= 0) OR ("reversalOfId" IS NOT NULL AND "qty" <= 0 AND "rejectQty" <= 0)
);
ALTER TABLE "QualityCheck" ADD CONSTRAINT "QualityCheck_counts" CHECK ("checkedQty" > 0 AND "defectiveQty" BETWEEN 0 AND "checkedQty" AND "totalDefects" >= "defectiveQty");
