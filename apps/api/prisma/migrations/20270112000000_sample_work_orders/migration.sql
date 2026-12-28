-- AlterTable
ALTER TABLE "SampleOrderSheet" ADD COLUMN     "approvedAt" TIMESTAMP(3),
ADD COLUMN     "details" JSONB,
ADD COLUMN     "notes" JSONB,
ADD COLUMN     "remakeReason" TEXT,
ADD COLUMN     "workOrderNo" TEXT;

-- AlterTable
ALTER TABLE "SampleFollow" ADD COLUMN     "notes" JSONB;

-- AlterTable
ALTER TABLE "SampleOrderColor" ADD COLUMN     "code" TEXT,
ADD COLUMN     "deliveredQty" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "printName" TEXT,
ADD COLUMN     "sewnOn" DATE,
ADD COLUMN     "sewnQty" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "size" TEXT,
ADD COLUMN     "stage" TEXT,
ADD COLUMN     "track" JSONB;

-- CreateTable
CREATE TABLE "SamplePlan" (
    "id" TEXT NOT NULL,
    "work" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "line" TEXT NOT NULL,
    "byName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SamplePlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SampleMade" (
    "id" TEXT NOT NULL,
    "what" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "line" TEXT,
    "qty" INTEGER NOT NULL,
    "byName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SampleMade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SampleManpower" (
    "id" TEXT NOT NULL,
    "work" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "line" TEXT NOT NULL,
    "people" DECIMAL(6,1) NOT NULL DEFAULT 0,
    "hours" DECIMAL(4,1) NOT NULL DEFAULT 0,
    "rate" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "overtime" DECIMAL(8,1) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SampleManpower_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SamplePlan_work_key_key" ON "SamplePlan"("work", "key");

-- CreateIndex
CREATE INDEX "SampleMade_day_idx" ON "SampleMade"("day");

-- CreateIndex
CREATE UNIQUE INDEX "SampleMade_what_key_day_key" ON "SampleMade"("what", "key", "day");

-- CreateIndex
CREATE UNIQUE INDEX "SampleManpower_work_day_line_key" ON "SampleManpower"("work", "day", "line");

-- CreateIndex
CREATE INDEX "SampleOrderSheet_workOrderNo_idx" ON "SampleOrderSheet"("workOrderNo");


-- What the sheet said about all its colours now stands on each of them; pieces sewn fill the colours one after the other.
UPDATE "SampleOrderColor" c SET "stage" = s."makeStage", "track" = s."track", "deliveredQty" = CASE WHEN s."sentAt" IS NOT NULL THEN c."qty" ELSE 0 END,
  "sewnQty" = CASE WHEN s."sentAt" IS NOT NULL THEN c."qty" ELSE LEAST(c."qty", GREATEST(0, s."sewnQty" - b."before")) END, "sewnOn" = s."sewnOn"
FROM "SampleOrderSheet" s, (SELECT "id", COALESCE(SUM("qty") OVER (PARTITION BY "sheetId" ORDER BY "id" ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS "before" FROM "SampleOrderColor") b
WHERE s."id" = c."sheetId" AND b."id" = c."id";
UPDATE "SampleOrderSheet" SET "approvedAt" = "updatedAt" WHERE "status" = 'APPROVED';
