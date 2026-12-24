-- The items that every new job of a buyer starts with, where the store changed the standard list.
CREATE TABLE "TrimsBuyerItems" (
    "buyer" TEXT NOT NULL,
    "items" JSONB NOT NULL,
    "revision" INTEGER NOT NULL,
    CONSTRAINT "TrimsBuyerItems_pkey" PRIMARY KEY ("buyer")
);
CREATE INDEX "TrimsBuyerItems_revision_idx" ON "TrimsBuyerItems"("revision");
