-- AlterTable
ALTER TABLE "SampleOrderSheet" ADD COLUMN     "comments" TEXT,
ADD COLUMN     "result" TEXT,
ADD COLUMN     "resultAt" DATE,
ADD COLUMN     "round" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "sampleStyleId" TEXT,
ADD COLUMN     "sentAt" DATE,
ADD COLUMN     "sentQty" INTEGER,
ADD COLUMN     "sentRef" TEXT;

-- CreateTable
CREATE TABLE "SampleStyle" (
    "id" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,
    "subBrand" TEXT,
    "styleNo" TEXT NOT NULL,
    "styleName" TEXT,
    "season" TEXT,
    "techPackDate" DATE,
    "requiredDate" DATE,
    "rounds" TEXT[],
    "merchandiserId" TEXT,
    "designer" TEXT,
    "designDoneAt" DATE,
    "decision" TEXT,
    "decisionQty" INTEGER,
    "decisionNote" TEXT,
    "decidedAt" DATE,
    "styleId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SampleStyle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JobFile" (
    "id" TEXT NOT NULL,
    "sampleStyleId" TEXT,
    "styleId" TEXT,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "storedAs" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "uploadedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SampleStyle_styleId_key" ON "SampleStyle"("styleId");

-- CreateIndex
CREATE INDEX "SampleStyle_buyerId_styleNo_idx" ON "SampleStyle"("buyerId", "styleNo");

-- CreateIndex
CREATE UNIQUE INDEX "JobFile_storedAs_key" ON "JobFile"("storedAs");

-- CreateIndex
CREATE INDEX "JobFile_sampleStyleId_idx" ON "JobFile"("sampleStyleId");

-- CreateIndex
CREATE INDEX "JobFile_styleId_idx" ON "JobFile"("styleId");

-- CreateIndex
CREATE INDEX "SampleOrderSheet_sampleStyleId_idx" ON "SampleOrderSheet"("sampleStyleId");

-- AddForeignKey
ALTER TABLE "SampleOrderSheet" ADD CONSTRAINT "SampleOrderSheet_sampleStyleId_fkey" FOREIGN KEY ("sampleStyleId") REFERENCES "SampleStyle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SampleStyle" ADD CONSTRAINT "SampleStyle_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "Buyer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SampleStyle" ADD CONSTRAINT "SampleStyle_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobFile" ADD CONSTRAINT "JobFile_sampleStyleId_fkey" FOREIGN KEY ("sampleStyleId") REFERENCES "SampleStyle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JobFile" ADD CONSTRAINT "JobFile_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE CASCADE ON UPDATE CASCADE;


ALTER TABLE "JobFile" ADD CONSTRAINT "JobFile_owner" CHECK ("sampleStyleId" IS NOT NULL OR "styleId" IS NOT NULL);
ALTER TABLE "SampleStyle" ADD CONSTRAINT "SampleStyle_decision" CHECK ("decision" IN ('ORDER', 'DROP'));
ALTER TABLE "SampleOrderSheet" ADD CONSTRAINT "SampleOrderSheet_result" CHECK ("result" IN ('APPROVED', 'REVISE'));

-- Jobs already in the workflow: the pre-production sample is a new step. A job whose file is due or handed over has passed it.
INSERT INTO "MerchStep" ("id", "styleId", "step", "status", "updatedAt")
SELECT 'pps' || md5(f."styleId"), f."styleId", 'PP_SAMPLE', CASE WHEN f."status" = 'WAIT' THEN 'READY' ELSE 'DONE' END, CURRENT_TIMESTAMP
FROM "MerchStep" f WHERE f."step" = 'FILE_HANDOVER'
ON CONFLICT ("styleId", "step") DO NOTHING;

-- The fabric order sheet now waits for CAD only, not for IE and thread.
UPDATE "MerchStep" s SET "status" = 'READY', "updatedAt" = CURRENT_TIMESTAMP
FROM "MerchStep" c WHERE c."styleId" = s."styleId" AND c."step" = 'CAD' AND c."status" = 'DONE' AND s."step" = 'FABRIC_SHEET' AND s."status" = 'WAIT';
