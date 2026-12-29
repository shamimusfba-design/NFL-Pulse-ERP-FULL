-- Trims Store: a job is closed with its final account, and one job lends goods to another.
ALTER TABLE "TrimsJob" ADD COLUMN "closedAt" DATE, ADD COLUMN "closedBy" TEXT, ADD COLUMN "closing" JSONB;
ALTER TABLE "TrimsItem" ADD COLUMN "loanQty" DECIMAL(14,3) NOT NULL DEFAULT 0;

CREATE TABLE "TrimsLoan" (
    "id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "fromJobId" TEXT NOT NULL,
    "fromItemId" TEXT NOT NULL,
    "toJobId" TEXT NOT NULL,
    "toItemId" TEXT NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "returnedQty" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "returnedDay" DATE,
    "settledDay" DATE,
    "createdById" TEXT,
    "createdByName" TEXT,
    "revision" INTEGER NOT NULL,
    CONSTRAINT "TrimsLoan_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TrimsLoan_fromJobId_idx" ON "TrimsLoan"("fromJobId");
CREATE INDEX "TrimsLoan_toJobId_idx" ON "TrimsLoan"("toJobId");
CREATE INDEX "TrimsLoan_revision_idx" ON "TrimsLoan"("revision");
ALTER TABLE "TrimsLoan" ADD CONSTRAINT "TrimsLoan_fromJobId_fkey" FOREIGN KEY ("fromJobId") REFERENCES "TrimsJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrimsLoan" ADD CONSTRAINT "TrimsLoan_toJobId_fkey" FOREIGN KEY ("toJobId") REFERENCES "TrimsJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The head of the store has the rights of the store, and may open a closed job again.
INSERT INTO "Role" ("id", "code", "name") VALUES ('role-trims-head', 'TRIMS_HEAD', 'Trims Store Head') ON CONFLICT ("code") DO NOTHING;
