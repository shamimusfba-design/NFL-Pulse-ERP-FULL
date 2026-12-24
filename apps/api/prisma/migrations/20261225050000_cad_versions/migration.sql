-- Every confirmed fabric consumption of a style is kept. The order workflow uses the newest one.
CREATE TABLE "CadVersion" (
  "id" TEXT NOT NULL, "styleId" TEXT NOT NULL, "version" INTEGER NOT NULL, "qty" INTEGER NOT NULL, "kgDz" DECIMAL(10,3) NOT NULL, "finishKg" DECIMAL(14,1) NOT NULL,
  "parts" JSONB NOT NULL, "remarks" TEXT, "reason" TEXT, "createdById" TEXT NOT NULL, "createdByName" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CadVersion_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CadVersion_styleId_version_key" ON "CadVersion"("styleId", "version");
ALTER TABLE "CadVersion" ADD CONSTRAINT "CadVersion_styleId_fkey" FOREIGN KEY ("styleId") REFERENCES "Style"("id") ON DELETE CASCADE ON UPDATE CASCADE;
