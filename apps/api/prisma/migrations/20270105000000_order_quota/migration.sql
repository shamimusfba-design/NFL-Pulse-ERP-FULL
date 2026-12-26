-- One record of the sub-brands (team, leader) and what each may take: pieces of a month, samples of a month, SMS of a collection.
CREATE TABLE "QuotaLine" (
    "id" TEXT NOT NULL,
    "team" TEXT NOT NULL DEFAULT '',
    "leader" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "buyers" TEXT[],
    "monthQty" INTEGER,
    "devQuota" INTEGER,
    "smsQuota" INTEGER,
    "otherQuota" INTEGER,
    "position" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuotaLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuotaLine_name_key" ON "QuotaLine"("name");

-- A job, or a buyer's merchandiser, whose sub-brand was picked by hand.
CREATE TABLE "QuotaAlias" (
    "key" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuotaAlias_pkey" PRIMARY KEY ("key")
);
CREATE INDEX "QuotaAlias_lineId_idx" ON "QuotaAlias"("lineId");
ALTER TABLE "QuotaAlias" ADD CONSTRAINT "QuotaAlias_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "QuotaLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Planning's own month figures: orders that are promised but have no PO yet, and the confirmed pieces of its summary. Typed ones carry the line.
CREATE TABLE "QuotaMonth" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "lineId" TEXT,
    "projected" INTEGER,
    "confirmed" INTEGER,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "QuotaMonth_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "QuotaMonth_month_name_key" ON "QuotaMonth"("month", "name");
CREATE INDEX "QuotaMonth_lineId_idx" ON "QuotaMonth"("lineId");
ALTER TABLE "QuotaMonth" ADD CONSTRAINT "QuotaMonth_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "QuotaLine"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Sales target of the whole factory in a month. The quotas of the sub-brands follow it.
CREATE TABLE "QuotaTarget" (
    "month" TEXT NOT NULL,
    "target" INTEGER NOT NULL,

    CONSTRAINT "QuotaTarget_pkey" PRIMARY KEY ("month")
);

-- The month limits of the sample page move over: the newest month of each line stays. 0 meant "no limit" there.
INSERT INTO "QuotaLine" ("id", "name", "buyers", "devQuota", "smsQuota", "updatedAt")
  SELECT DISTINCT ON ("line") "id", "line", '{}', NULLIF("odQuota", 0), NULLIF("smsQuota", 0), now() FROM "SampleQuota" ORDER BY "line", "month" DESC;
DROP TABLE "SampleQuota";

-- Why Planning approved a sample over the quota.
ALTER TABLE "SampleOrderSheet" ADD COLUMN "quotaNote" JSONB;
