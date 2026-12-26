-- Settings of the factory that are not one number: date and week format, own names of the labels.
CREATE TABLE "FactorySetting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedByName" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FactorySetting_pkey" PRIMARY KEY ("key")
);
