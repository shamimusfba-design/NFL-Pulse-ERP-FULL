-- CreateTable
CREATE TABLE "TrimsChange" (
    "revision" INTEGER NOT NULL,
    "clientRef" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "deletedJobIds" TEXT[],
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TrimsChange_pkey" PRIMARY KEY ("revision")
);

-- CreateTable
CREATE TABLE "TrimsJob" (
    "id" TEXT NOT NULL,
    "jobNo" TEXT NOT NULL,
    "buyer" TEXT NOT NULL,
    "styleNo" TEXT NOT NULL,
    "itemDescription" TEXT NOT NULL,
    "orderQty" INTEGER NOT NULL,
    "merchandiser" TEXT NOT NULL,
    "shipmentDate" DATE,
    "ccd" DATE,
    "tnaSlot" TEXT NOT NULL,
    "sewingLine" TEXT NOT NULL,
    "requestDate" DATE,
    "checklistStatus" TEXT NOT NULL,
    "storeReviewNote" TEXT,
    "reviewRequestedAt" DATE,
    "acceptedAt" DATE,
    "acceptedBy" TEXT,
    "createdRevision" INTEGER NOT NULL,
    "sortNo" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,

    CONSTRAINT "TrimsJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrimsItem" (
    "jobId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "sortNo" INTEGER NOT NULL,
    "itemName" TEXT NOT NULL,
    "baseName" TEXT,
    "colour" TEXT,
    "size" TEXT,
    "category" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "consumption" DECIMAL(14,4) NOT NULL,
    "consumptionUnit" TEXT NOT NULL,
    "consumptionSource" TEXT NOT NULL,
    "requiredQty" DECIMAL(14,3) NOT NULL,
    "wastagePct" DECIMAL(7,3) NOT NULL,
    "totalOrderQty" DECIMAL(14,3) NOT NULL,
    "receivedQty" DECIMAL(14,3) NOT NULL,
    "deliveredQty" DECIMAL(14,3) NOT NULL,
    "rackNo" TEXT NOT NULL,
    "shelfNo" TEXT NOT NULL,
    "locationConfirmed" BOOLEAN NOT NULL DEFAULT false,
    "qualityStatus" TEXT NOT NULL,
    "failRemarks" TEXT,
    "supplierName" TEXT NOT NULL,
    "lotBatchNo" TEXT,
    "lastUpdated" DATE,
    "stockEntry" TEXT,

    CONSTRAINT "TrimsItem_pkey" PRIMARY KEY ("jobId","id")
);

-- CreateTable
CREATE TABLE "TrimsRack" (
    "rackId" TEXT NOT NULL,
    "sortNo" INTEGER NOT NULL,
    "side" TEXT NOT NULL,
    "dedicatedBuyer" TEXT NOT NULL,
    "zone" TEXT NOT NULL,
    "shelves" JSONB NOT NULL,
    "revision" INTEGER NOT NULL,

    CONSTRAINT "TrimsRack_pkey" PRIMARY KEY ("rackId")
);

-- CreateTable
CREATE TABLE "TrimsGatePass" (
    "no" TEXT NOT NULL,
    "jobNo" TEXT NOT NULL,
    "buyer" TEXT NOT NULL,
    "styleNo" TEXT NOT NULL,
    "sewingLine" TEXT NOT NULL,
    "receivedBy" TEXT,
    "issuedAt" TIMESTAMP(3) NOT NULL,
    "lines" JSONB NOT NULL,
    "revision" INTEGER NOT NULL,
    "sortNo" INTEGER NOT NULL,

    CONSTRAINT "TrimsGatePass_pkey" PRIMARY KEY ("no")
);

-- CreateTable
CREATE TABLE "TrimsMovement" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL,
    "day" DATE NOT NULL,
    "type" TEXT NOT NULL,
    "jobId" TEXT,
    "itemId" TEXT,
    "jobNo" TEXT NOT NULL,
    "buyer" TEXT NOT NULL,
    "itemName" TEXT NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit" TEXT NOT NULL,
    "ref" TEXT NOT NULL,
    "party" TEXT NOT NULL,
    "note" TEXT,
    "createdById" TEXT,
    "createdByName" TEXT,
    "revision" INTEGER NOT NULL,
    "sortNo" INTEGER NOT NULL,

    CONSTRAINT "TrimsMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TrimsChange_clientRef_key" ON "TrimsChange"("clientRef");

-- CreateIndex
CREATE INDEX "TrimsJob_jobNo_idx" ON "TrimsJob"("jobNo");

-- CreateIndex
CREATE INDEX "TrimsJob_revision_idx" ON "TrimsJob"("revision");

-- CreateIndex
CREATE UNIQUE INDEX "TrimsJob_buyer_jobNo_key" ON "TrimsJob"("buyer", "jobNo");

-- CreateIndex
CREATE INDEX "TrimsRack_revision_idx" ON "TrimsRack"("revision");

-- CreateIndex
CREATE INDEX "TrimsGatePass_revision_sortNo_idx" ON "TrimsGatePass"("revision", "sortNo");

-- CreateIndex
CREATE INDEX "TrimsGatePass_jobNo_idx" ON "TrimsGatePass"("jobNo");

-- CreateIndex
CREATE INDEX "TrimsMovement_revision_sortNo_idx" ON "TrimsMovement"("revision", "sortNo");

-- CreateIndex
CREATE INDEX "TrimsMovement_jobId_itemId_idx" ON "TrimsMovement"("jobId", "itemId");

-- CreateIndex
CREATE INDEX "TrimsMovement_day_idx" ON "TrimsMovement"("day");

-- AddForeignKey
ALTER TABLE "TrimsItem" ADD CONSTRAINT "TrimsItem_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "TrimsJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TrimsMovement" ADD CONSTRAINT "TrimsMovement_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "TrimsJob"("id") ON DELETE SET NULL ON UPDATE CASCADE;

