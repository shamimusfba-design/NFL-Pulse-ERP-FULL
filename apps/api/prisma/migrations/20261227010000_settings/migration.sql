-- The limits that Management changed, and how each user wants the screens.
CREATE TABLE "FactoryLimit" ("key" TEXT NOT NULL, "value" DOUBLE PRECISION NOT NULL, "updatedByName" TEXT, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "FactoryLimit_pkey" PRIMARY KEY ("key"));
CREATE TABLE "UserPreference" ("userId" TEXT NOT NULL, "data" JSONB NOT NULL, "updatedAt" TIMESTAMP(3) NOT NULL, CONSTRAINT "UserPreference_pkey" PRIMARY KEY ("userId"));
