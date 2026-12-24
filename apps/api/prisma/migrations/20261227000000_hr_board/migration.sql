-- HR: late, overtime, joined and left per department and day; renewals of licences and the open points of audits.
ALTER TABLE "HrAttendance" ADD COLUMN "late" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "otHours" DOUBLE PRECISION NOT NULL DEFAULT 0, ADD COLUMN "joined" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "quit" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "ComplianceRecord" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'LICENCE', ADD COLUMN "appliedOn" DATE;
CREATE TABLE "ComplianceFinding" (
  "id" TEXT NOT NULL, "recordId" TEXT NOT NULL, "point" TEXT NOT NULL, "department" TEXT NOT NULL, "responsible" TEXT, "dueOn" DATE NOT NULL,
  "doneOn" DATE, "doneNote" TEXT, "doneByName" TEXT, "createdByName" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ComplianceFinding_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ComplianceFinding_recordId_idx" ON "ComplianceFinding"("recordId");
ALTER TABLE "ComplianceFinding" ADD CONSTRAINT "ComplianceFinding_recordId_fkey" FOREIGN KEY ("recordId") REFERENCES "ComplianceRecord"("id") ON DELETE CASCADE ON UPDATE CASCADE;
