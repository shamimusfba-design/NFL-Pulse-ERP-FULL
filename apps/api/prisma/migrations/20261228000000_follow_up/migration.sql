-- Shipment entries carry the purchase order and the way of shipping; samples carry the day of every step.
ALTER TABLE "ProductionEntry" ADD COLUMN "poNo" TEXT;
ALTER TABLE "ProductionEntry" ADD COLUMN "shipMode" TEXT;
ALTER TABLE "SampleScheduleLine" ADD COLUMN "track" JSONB;
ALTER TABLE "SampleOrderSheet" ADD COLUMN "track" JSONB;
