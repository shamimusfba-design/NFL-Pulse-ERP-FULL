-- Finished Goods Warehouse: where the packed cartons of every purchase order lie, by carton number.
CREATE TABLE "CartonMove" (
    "id" TEXT NOT NULL,
    "entryDate" DATE NOT NULL,
    "kind" TEXT NOT NULL,
    "styleId" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "fromNo" INTEGER NOT NULL,
    "toNo" INTEGER NOT NULL,
    "perCarton" INTEGER NOT NULL DEFAULT 0,
    "qty" INTEGER NOT NULL,
    "block" TEXT,
    "challanNo" TEXT,
    "remarks" TEXT,
    "voidedAt" TIMESTAMP(3),
    "voidReason" TEXT,
    "voidedByName" TEXT,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CartonMove_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CartonMove_purchaseOrderId_createdAt_idx" ON "CartonMove"("purchaseOrderId", "createdAt");
CREATE INDEX "CartonMove_styleId_idx" ON "CartonMove"("styleId");
CREATE INDEX "CartonMove_entryDate_idx" ON "CartonMove"("entryDate");
ALTER TABLE "CartonMove" ADD CONSTRAINT "CartonMove_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CartonMove" ADD CONSTRAINT "CartonMove_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
