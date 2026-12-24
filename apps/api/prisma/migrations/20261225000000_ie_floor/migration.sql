-- Line day (people and hours), stoppages with people affected, changeovers that can be cancelled, and the IE settings.
ALTER TABLE "IeActualAssignment" ADD COLUMN "overtimePeople" INTEGER, ADD COLUMN "workedHours" DOUBLE PRECISION, ADD COLUMN "updatedByName" TEXT;
ALTER TABLE "IeNptRecord" ADD COLUMN "stopMinutes" DOUBLE PRECISION, ADD COLUMN "peopleAffected" INTEGER, ADD COLUMN "hour" INTEGER, ADD COLUMN "styleId" TEXT, ADD COLUMN "createdByName" TEXT, ADD COLUMN "voidedAt" TIMESTAMP(3), ADD COLUMN "voidReason" TEXT;
ALTER TABLE "IeQcoRecord" ADD COLUMN "styleId" TEXT, ADD COLUMN "previousJob" TEXT, ADD COLUMN "createdByName" TEXT, ADD COLUMN "voidedAt" TIMESTAMP(3), ADD COLUMN "voidReason" TEXT;

CREATE TABLE "IeSetting" (
  "id" TEXT NOT NULL,
  "countHelpers" BOOLEAN NOT NULL DEFAULT true,
  "countFinishing" BOOLEAN NOT NULL DEFAULT true,
  "normalHours" INTEGER NOT NULL DEFAULT 8,
  "shortBelow" INTEGER NOT NULL DEFAULT 200,
  "shortFactor" DOUBLE PRECISION NOT NULL DEFAULT 2,
  "stopTypes" JSONB NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "IeSetting_pkey" PRIMARY KEY ("id")
);
