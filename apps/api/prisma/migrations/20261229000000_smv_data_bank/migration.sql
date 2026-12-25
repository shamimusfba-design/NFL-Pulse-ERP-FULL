-- SMV data bank: standard minutes of every operation that IE has timed.
CREATE TABLE "IeOperation" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "part" TEXT NOT NULL DEFAULT 'SEWING',
    "groupName" TEXT NOT NULL DEFAULT '',
    "operation" TEXT NOT NULL,
    "machineType" TEXT NOT NULL DEFAULT '',
    "fabric" TEXT NOT NULL DEFAULT '',
    "item" TEXT NOT NULL DEFAULT '',
    "stitchLength" TEXT NOT NULL DEFAULT '',
    "smv" DOUBLE PRECISION NOT NULL,
    "estimated" BOOLEAN NOT NULL DEFAULT false,
    "studiedOn" TIMESTAMP(3),
    "remarks" TEXT NOT NULL DEFAULT '',
    "sourceFileName" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "IeOperation_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "IeOperation_code_key" ON "IeOperation"("code");
CREATE INDEX "IeOperation_active_part_idx" ON "IeOperation"("active", "part");
