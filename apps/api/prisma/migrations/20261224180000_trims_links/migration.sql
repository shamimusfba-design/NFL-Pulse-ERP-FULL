-- Trims list of merchandising arrives in the store; goods back from the line; cancelled gate passes.
ALTER TABLE "TrimsItem" ADD COLUMN "leftoverQty" DECIMAL(14,3) NOT NULL DEFAULT 0;
ALTER TABLE "TrimsItem" ADD COLUMN "checklistLineId" TEXT;
ALTER TABLE "TrimsGatePass" ADD COLUMN "cancelledAt" TIMESTAMP(3);
ALTER TABLE "TrimsGatePass" ADD COLUMN "cancelledBy" TEXT;
ALTER TABLE "TrimsGatePass" ADD COLUMN "cancelReason" TEXT;
CREATE INDEX "TrimsItem_checklistLineId_idx" ON "TrimsItem"("checklistLineId");
