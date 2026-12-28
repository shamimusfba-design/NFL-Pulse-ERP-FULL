-- The sheet "Sample Fabric Production & Delivery Schedule (Knitting & Dyeing)": one line per style, colour and fabric. Kg are totals, as in the sheet.
CREATE TABLE "SampleFabricLine" (
  "id" TEXT NOT NULL,
  "month" TEXT NOT NULL,
  "rowKey" TEXT NOT NULL,
  "seq" INTEGER NOT NULL DEFAULT 0,
  "buyer" TEXT NOT NULL,
  "sampleType" TEXT,
  "coll" TEXT,
  "styleNo" TEXT NOT NULL,
  "process" TEXT,
  "colour" TEXT NOT NULL,
  "fabric" TEXT,
  "gsm" TEXT,
  "orderKg" DECIMAL(12,2),
  "receivedOn" DATE,
  "knitKg" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "knitStart" DATE,
  "knitEnd" DATE,
  "challan" TEXT,
  "knitClosedOn" DATE,
  "batch" TEXT,
  "dyedOn" DATE,
  "deliveredKg" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "dyeStart" DATE,
  "dyeEnd" DATE,
  "aopEnd" TEXT,
  "deliveredOn" DATE,
  "remarks" TEXT,
  "merchandiser" TEXT,
  "slot" TEXT,
  "texts" JSONB,
  "matchKey" TEXT NOT NULL,
  "editedAt" TIMESTAMP(3),
  "updatedByName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SampleFabricLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SampleFabricLine_month_rowKey_key" ON "SampleFabricLine"("month", "rowKey");
CREATE INDEX "SampleFabricLine_matchKey_idx" ON "SampleFabricLine"("matchKey");
-- Pieces cut of one colour of a sample on one day, and the colours that go before the others.
CREATE TABLE "SampleCut" (
  "id" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "day" DATE NOT NULL,
  "qty" INTEGER NOT NULL,
  "byName" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SampleCut_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SampleCut_key_day_key" ON "SampleCut"("key", "day");
CREATE INDEX "SampleCut_day_idx" ON "SampleCut"("day");
CREATE TABLE "SamplePriority" (
  "key" TEXT NOT NULL,
  "byName" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SamplePriority_pkey" PRIMARY KEY ("key")
);
