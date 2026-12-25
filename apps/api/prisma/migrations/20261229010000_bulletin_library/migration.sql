-- Library of operation bulletins. A new bulletin starts as a copy of one of these.
CREATE TABLE "IeBulletinDoc" (
    "id" TEXT NOT NULL,
    "jobNo" TEXT NOT NULL,
    "styleNo" TEXT NOT NULL,
    "variant" TEXT NOT NULL DEFAULT '',
    "buyer" TEXT NOT NULL DEFAULT '',
    "itemGroup" TEXT NOT NULL DEFAULT '',
    "subItem" TEXT NOT NULL DEFAULT '',
    "garment" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL DEFAULT '',
    "standard" TEXT,
    "smv" DOUBLE PRECISION NOT NULL,
    "manpower" INTEGER NOT NULL DEFAULT 0,
    "processes" INTEGER NOT NULL DEFAULT 0,
    "data" JSONB NOT NULL,
    "previous" JSONB,
    "sourceBatchId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IeBulletinDoc_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IeBulletinDoc_jobNo_styleNo_variant_key" ON "IeBulletinDoc"("jobNo", "styleNo", "variant");
CREATE INDEX "IeBulletinDoc_active_itemGroup_subItem_idx" ON "IeBulletinDoc"("active", "itemGroup", "subItem");
CREATE INDEX "IeBulletinDoc_sourceBatchId_idx" ON "IeBulletinDoc"("sourceBatchId");
