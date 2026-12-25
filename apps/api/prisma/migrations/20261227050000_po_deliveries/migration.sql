-- The destinations of a PO: each with its own pcs, CCD, boxes and colour x size.
CREATE TABLE "PurchaseOrderDelivery" (
    "id" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "destination" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "ccd" TIMESTAMP(3),
    "cancelDate" TIMESTAMP(3),
    "port" TEXT,
    "transport" TEXT,
    "terms" TEXT,
    "pack" TEXT,
    "polybag" BOOLEAN,
    "boxes" INTEGER,
    "perBox" INTEGER,
    "cells" JSONB,
    CONSTRAINT "PurchaseOrderDelivery_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PurchaseOrderDelivery_purchaseOrderId_lineNo_key" ON "PurchaseOrderDelivery"("purchaseOrderId", "lineNo");
ALTER TABLE "PurchaseOrderDelivery" ADD CONSTRAINT "PurchaseOrderDelivery_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
