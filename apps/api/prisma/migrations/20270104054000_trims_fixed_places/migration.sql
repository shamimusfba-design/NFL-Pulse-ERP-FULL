-- The fixed rack and shelf of items, per buyer (an empty name: all buyers).
CREATE TABLE "TrimsBuyerPlaces" (
    "buyer" TEXT NOT NULL,
    "places" JSONB NOT NULL,
    "revision" INTEGER NOT NULL,

    CONSTRAINT "TrimsBuyerPlaces_pkey" PRIMARY KEY ("buyer")
);
CREATE INDEX "TrimsBuyerPlaces_revision_idx" ON "TrimsBuyerPlaces"("revision");
