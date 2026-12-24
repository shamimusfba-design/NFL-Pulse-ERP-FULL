-- The buyers whose orders a buyer login may read.
CREATE TABLE "UserBuyer" (
    "userId" TEXT NOT NULL,
    "buyerId" TEXT NOT NULL,

    CONSTRAINT "UserBuyer_pkey" PRIMARY KEY ("userId","buyerId")
);
CREATE INDEX "UserBuyer_buyerId_idx" ON "UserBuyer"("buyerId");
ALTER TABLE "UserBuyer" ADD CONSTRAINT "UserBuyer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UserBuyer" ADD CONSTRAINT "UserBuyer_buyerId_fkey" FOREIGN KEY ("buyerId") REFERENCES "Buyer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "Role" ("id", "code", "name") VALUES ('role_buyer', 'BUYER', 'Buyer (read only)') ON CONFLICT ("code") DO NOTHING;
