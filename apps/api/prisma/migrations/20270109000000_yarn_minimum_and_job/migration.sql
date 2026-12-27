-- Besides the minimum in the store, a count has a minimum on order; empty means the same kg.
ALTER TABLE "YarnCount" ADD COLUMN "pipeKg" DECIMAL(14,2);
-- Every job has its own yarn requisition; empty for an estimate before the order.
ALTER TABLE "YarnRequisition" ADD COLUMN "jobNo" TEXT;
