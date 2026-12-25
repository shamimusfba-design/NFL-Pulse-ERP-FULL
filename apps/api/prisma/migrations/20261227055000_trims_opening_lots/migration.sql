-- How the stock that came with the workbook arrived: [{ day, qty, ref }], oldest first.
ALTER TABLE "TrimsItem" ADD COLUMN "openingLots" JSONB;
