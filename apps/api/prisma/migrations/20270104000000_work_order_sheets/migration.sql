-- Work order sheets given to suppliers: trims, printing, embroidery, dyeing, knitting, yarn dyeing.
CREATE TABLE "WorkOrderSheet" (
    "id" TEXT NOT NULL,
    "no" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "revision" INTEGER NOT NULL DEFAULT 0,
    "supplier" TEXT NOT NULL,
    "styleIds" TEXT[],
    "data" JSONB NOT NULL,
    "issuedAt" TIMESTAMP(3),
    "issuedByName" TEXT,
    "cancelReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkOrderSheet_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WorkOrderSheet_no_key" ON "WorkOrderSheet"("no");
CREATE INDEX "WorkOrderSheet_kind_status_idx" ON "WorkOrderSheet"("kind", "status");
