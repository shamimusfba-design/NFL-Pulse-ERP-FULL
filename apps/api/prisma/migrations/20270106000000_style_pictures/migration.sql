-- Front picture is imageUrl. The back is needed only for a garment with a print on its back.
ALTER TABLE "Style" ADD COLUMN "backImageUrl" TEXT;
ALTER TABLE "Style" ADD COLUMN "backPrint" BOOLEAN NOT NULL DEFAULT false;
