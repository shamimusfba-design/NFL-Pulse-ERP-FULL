-- Packing and shipment entries can carry the number of cartons.
ALTER TABLE "ProductionEntry" ADD COLUMN "cartons" INTEGER;
