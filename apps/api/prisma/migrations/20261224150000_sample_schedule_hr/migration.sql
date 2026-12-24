-- CreateTable
CREATE TABLE "SampleScheduleLine" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "rowKey" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "buyer" TEXT NOT NULL,
    "brand" TEXT,
    "merchandiser" TEXT,
    "styleNo" TEXT NOT NULL,
    "types" TEXT[],
    "color" TEXT NOT NULL,
    "coll" TEXT,
    "finish" TEXT,
    "qty" INTEGER NOT NULL,
    "receivedOn" DATE,
    "dyeClose" DATE,
    "sewStart" DATE,
    "sewClose" DATE,
    "dueOn" DATE,
    "sewnQty" INTEGER NOT NULL DEFAULT 0,
    "sewnOn" DATE,
    "deliveredQty" INTEGER NOT NULL DEFAULT 0,
    "deliveredOn" DATE,
    "stage" TEXT NOT NULL,
    "place" TEXT,
    "delayReason" TEXT,
    "note" TEXT,
    "editedAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SampleScheduleLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HrAttendance" (
    "id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "factoryCode" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "onRoll" INTEGER NOT NULL,
    "present" INTEGER NOT NULL,
    "leave" INTEGER NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "updatedById" TEXT NOT NULL,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HrAttendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ComplianceRecord" (
    "id" TEXT NOT NULL,
    "factoryCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "authority" TEXT,
    "referenceNo" TEXT,
    "issuedOn" DATE,
    "expiresOn" DATE,
    "responsible" TEXT,
    "note" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT NOT NULL,
    "updatedByName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ComplianceRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "SampleScheduleLine_month_rowKey_key" ON "SampleScheduleLine"("month", "rowKey");

-- CreateIndex
CREATE UNIQUE INDEX "HrAttendance_day_factoryCode_department_key" ON "HrAttendance"("day", "factoryCode", "department");

-- CreateIndex
CREATE INDEX "ComplianceRecord_expiresOn_idx" ON "ComplianceRecord"("expiresOn");

ALTER TABLE "SampleScheduleLine" ADD CONSTRAINT "SampleScheduleLine_qty_check" CHECK ("qty" > 0 AND "sewnQty" BETWEEN 0 AND "qty" AND "deliveredQty" BETWEEN 0 AND "qty");
ALTER TABLE "HrAttendance" ADD CONSTRAINT "HrAttendance_count_check" CHECK ("onRoll" >= 0 AND "present" >= 0 AND "leave" >= 0 AND "present" + "leave" <= "onRoll");
-- A running database gets the new role here; a new database gets it from the seed as well.
INSERT INTO "Role" ("id", "code", "name") VALUES ('role_hr', 'HR', 'HR & Compliance') ON CONFLICT ("code") DO NOTHING;
