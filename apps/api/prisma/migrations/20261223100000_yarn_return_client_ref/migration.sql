-- The same yarn return sent twice is saved once.
ALTER TABLE "YarnReturn" ADD COLUMN "clientRef" TEXT;
CREATE UNIQUE INDEX "YarnReturn_clientRef_key" ON "YarnReturn"("clientRef");
