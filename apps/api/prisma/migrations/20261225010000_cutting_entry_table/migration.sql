-- Cutting entries can name the cutting table and the fabric that was laid.
ALTER TABLE "ProductionEntry" ADD COLUMN "tableCode" TEXT, ADD COLUMN "fabricKg" DECIMAL(12,2);
