CREATE TABLE "CuttingPlanLine" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "planDate" DATE NOT NULL,
    "tableCode" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "fabricIn" BOOLEAN NOT NULL DEFAULT false,
    "updatedById" TEXT NOT NULL,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CuttingPlanLine_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "CuttingPlanLine_kind_check" CHECK ("kind" IN ('RELAX', 'CUT')),
    CONSTRAINT "CuttingPlanLine_qty_check" CHECK ("qty" > 0)
);
CREATE UNIQUE INDEX "CuttingPlanLine_kind_planDate_tableCode_styleId_color_key" ON "CuttingPlanLine"("kind", "planDate", "tableCode", "styleId", "color");
CREATE INDEX "CuttingPlanLine_styleId_idx" ON "CuttingPlanLine"("styleId");
ALTER TABLE "CuttingPlanLine" ADD CONSTRAINT "CuttingPlanLine_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "LayPlan" (
    "id" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "data" JSONB NOT NULL,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMP(3),
    "updatedById" TEXT NOT NULL,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LayPlan_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "LayPlan_styleId_key" ON "LayPlan"("styleId");
ALTER TABLE "LayPlan" ADD CONSTRAINT "LayPlan_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
