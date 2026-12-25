-- Quality checks of the sections that are not a sewing line check or a final inspection: fabric, cutting, print,
-- embroidery, the line audit (OQL), the buyer's in-line inspection, finishing and pre-final.
CREATE TABLE "SectionCheck" (
    "id" TEXT NOT NULL,
    "checkDate" DATE NOT NULL,
    "stage" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "color" TEXT,
    "lineId" TEXT,
    "lineName" TEXT,
    "place" TEXT,
    "hour" INTEGER,
    "lotQty" DOUBLE PRECISION,
    "checkedQty" DOUBLE PRECISION NOT NULL,
    "defectiveQty" DOUBLE PRECISION NOT NULL,
    "totalDefects" INTEGER NOT NULL,
    "defects" JSONB NOT NULL,
    "rectifiedQty" INTEGER,
    "points" DOUBLE PRECISION,
    "result" TEXT,
    "remarks" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SectionCheck_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SectionCheck_checkDate_stage_idx" ON "SectionCheck"("checkDate", "stage");
CREATE INDEX "SectionCheck_styleId_idx" ON "SectionCheck"("styleId");
ALTER TABLE "SectionCheck" ADD CONSTRAINT "SectionCheck_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Needles of a sewing line on one day.
CREATE TABLE "NeedleLog" (
    "id" TEXT NOT NULL,
    "logDate" DATE NOT NULL,
    "lineId" TEXT NOT NULL,
    "lineName" TEXT NOT NULL,
    "machines" INTEGER,
    "changed" INTEGER NOT NULL DEFAULT 0,
    "broken" INTEGER NOT NULL DEFAULT 0,
    "missing" INTEGER NOT NULL DEFAULT 0,
    "machine" TEXT,
    "needleSize" TEXT,
    "remarks" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "NeedleLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "NeedleLog_logDate_idx" ON "NeedleLog"("logDate");

-- The quality people of each section enter only their own checks.
INSERT INTO "Role" ("id", "code", "name") VALUES
  ('role-cutting-qc', 'CUTTING_QC', 'Cutting Quality'), ('role-print-qc', 'PRINT_QC', 'Print & Embroidery Quality'),
  ('role-sewing-qc', 'SEWING_QC', 'Sewing Line Quality'), ('role-finishing-qc', 'FINISHING_QC', 'Finishing Quality')
ON CONFLICT ("code") DO NOTHING;
INSERT INTO "RolePermission" ("roleId", "permissionId")
  SELECT n."id", p."permissionId" FROM "Role" n, "Role" q JOIN "RolePermission" p ON p."roleId" = q."id"
  WHERE q."code" = 'QUALITY' AND n."code" IN ('CUTTING_QC', 'PRINT_QC', 'SEWING_QC', 'FINISHING_QC')
ON CONFLICT DO NOTHING;
