-- Required = garments x per piece x (1 + extra %). Empty where nobody has given it: the quantity then stands as entered.
-- imported: goods from abroad, followed up on their own.
ALTER TABLE "TrimsItem" ADD COLUMN "perPiece" DECIMAL(14,4), ADD COLUMN "pieces" INTEGER, ADD COLUMN "imported" BOOLEAN NOT NULL DEFAULT false;
