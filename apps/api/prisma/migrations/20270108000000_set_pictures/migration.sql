-- A top and bottom set has its own pictures for the bottom; imageUrl and backImageUrl are then the top.
ALTER TABLE "Style" ADD COLUMN "topBottom" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Style" ADD COLUMN "bottomImageUrl" TEXT;
ALTER TABLE "Style" ADD COLUMN "bottomBackImageUrl" TEXT;
ALTER TABLE "Style" ADD COLUMN "bottomBackPrint" BOOLEAN NOT NULL DEFAULT false;
