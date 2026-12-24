-- The sample room writes how far a sample ordered in the ERP is, the same way as a line of the monthly schedule.
ALTER TABLE "SampleOrderSheet" ADD COLUMN "makeStage" TEXT, ADD COLUMN "sewnQty" INTEGER NOT NULL DEFAULT 0, ADD COLUMN "sewnOn" DATE, ADD COLUMN "place" TEXT, ADD COLUMN "delayReason" TEXT, ADD COLUMN "makeNote" TEXT;
