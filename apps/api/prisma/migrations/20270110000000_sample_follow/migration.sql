-- Pictures, decision, materials and T&A of the samples of the monthly report, and the answer of every section to its sample work order.
ALTER TABLE "SampleOrderSheet" ADD COLUMN "sections" JSONB;
ALTER TABLE "JobFile" ADD COLUMN "styleKey" TEXT;
-- A file belongs to one owner: a sample style, a job, or a style known only from the report
ALTER TABLE "JobFile" DROP CONSTRAINT "JobFile_owner";
ALTER TABLE "JobFile" ADD CONSTRAINT "JobFile_owner" CHECK (num_nonnulls("sampleStyleId", "styleId", "styleKey") = 1);
CREATE INDEX "JobFile_styleKey_idx" ON "JobFile"("styleKey");
CREATE TABLE "SampleFollow" (
  "id" TEXT NOT NULL,
  "styleKey" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT '',
  "month" TEXT NOT NULL DEFAULT '',
  "image" TEXT,
  "start" TEXT,
  "decision" TEXT,
  "decisionNote" TEXT,
  "labDipStatus" TEXT,
  "trimsStatus" TEXT,
  "yarnReqStatus" TEXT,
  "tna" JSONB,
  "plannedDelivery" DATE,
  "sections" JSONB,
  "approvedAt" TIMESTAMP(3),
  "approvedByName" TEXT,
  "updatedByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SampleFollow_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SampleFollow_styleKey_kind_month_key" ON "SampleFollow"("styleKey", "kind", "month");
