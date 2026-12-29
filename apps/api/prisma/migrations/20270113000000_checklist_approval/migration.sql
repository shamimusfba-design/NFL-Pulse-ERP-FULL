-- The merchandiser's trims list goes to Planning before the store gets it.
ALTER TABLE "TrimsChecklist" ADD COLUMN "submittedAt" TIMESTAMP(3), ADD COLUMN "approvedAt" TIMESTAMP(3), ADD COLUMN "returnNote" TEXT;
