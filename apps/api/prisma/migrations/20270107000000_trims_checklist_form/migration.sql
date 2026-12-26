-- The merchandiser's checklist (BOM): colour, measurement, supplier and imported goods in columns of their own.
ALTER TABLE "TrimsChecklistLine"
  ADD COLUMN "colour" TEXT,
  ADD COLUMN "size" TEXT,
  ADD COLUMN "supplier" TEXT,
  ADD COLUMN "forColour" TEXT,
  ADD COLUMN "imported" BOOLEAN NOT NULL DEFAULT false;
