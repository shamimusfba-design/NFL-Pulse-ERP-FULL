-- Work that comes from the section before: which step it is, how much is waiting, since when, and from whom.
ALTER TABLE "Task" ADD COLUMN "flowKey" TEXT, ADD COLUMN "readyQty" DOUBLE PRECISION, ADD COLUMN "readyUnit" TEXT, ADD COLUMN "readyAt" TIMESTAMP(3), ADD COLUMN "fromSection" TEXT;
CREATE INDEX "Task_flowKey_status_idx" ON "Task"("flowKey", "status");
