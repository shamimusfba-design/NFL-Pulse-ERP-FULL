-- What one colour of a sample needs, and what sample knitting, sample dyeing and the sample cutting made of it each day.
CREATE TABLE "SampleNeed" (
  "key" TEXT NOT NULL,
  "finishKg" DECIMAL(12,2),
  "knitKg" DECIMAL(12,2),
  "info" JSONB,
  "priority" BOOLEAN NOT NULL DEFAULT false,
  "updatedByName" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SampleNeed_pkey" PRIMARY KEY ("key")
);
CREATE TABLE "SampleQty" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "qty" DECIMAL(12,2) NOT NULL,
  "byName" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SampleQty_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SampleQty_key_kind_day_key" ON "SampleQty"("key", "kind", "day");
CREATE INDEX "SampleQty_day_idx" ON "SampleQty"("day");
