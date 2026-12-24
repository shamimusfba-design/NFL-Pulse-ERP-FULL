-- Yarn and knitting entries are corrected with a reversal that keeps its reason. A yarn return knows its knitting line.
ALTER TABLE "YarnReceipt" ADD COLUMN "reversalOfId" TEXT, ADD COLUMN "reversalReason" TEXT;
CREATE UNIQUE INDEX "YarnReceipt_reversalOfId_key" ON "YarnReceipt"("reversalOfId");
ALTER TABLE "YarnIssue" ADD COLUMN "reversalOfId" TEXT, ADD COLUMN "reversalReason" TEXT;
CREATE UNIQUE INDEX "YarnIssue_reversalOfId_key" ON "YarnIssue"("reversalOfId");
ALTER TABLE "YarnReturn" ADD COLUMN "reversalOfId" TEXT, ADD COLUMN "reversalReason" TEXT;
CREATE UNIQUE INDEX "YarnReturn_reversalOfId_key" ON "YarnReturn"("reversalOfId");
ALTER TABLE "KnitProduction" ADD COLUMN "reversalOfId" TEXT, ADD COLUMN "reversalReason" TEXT;
CREATE UNIQUE INDEX "KnitProduction_reversalOfId_key" ON "KnitProduction"("reversalOfId");
ALTER TABLE "YarnReturn" ADD COLUMN "knitLineId" TEXT;
CREATE INDEX "YarnIssue_knitLineId_idx" ON "YarnIssue"("knitLineId");
CREATE INDEX "YarnIssue_lotId_idx" ON "YarnIssue"("lotId");
ALTER TABLE "KnitInspection" ADD COLUMN "voidedAt" TIMESTAMP(3), ADD COLUMN "voidReason" TEXT;
