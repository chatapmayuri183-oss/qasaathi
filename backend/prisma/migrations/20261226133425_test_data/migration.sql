-- CreateTable
CREATE TABLE "TestDataSet" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fields" JSONB NOT NULL,
    "locale" TEXT NOT NULL DEFAULT 'en_IN',
    "seed" INTEGER NOT NULL,
    "count" INTEGER NOT NULL,
    "rows" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestDataSet_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TestDataSet_projectId_createdAt_idx" ON "TestDataSet"("projectId", "createdAt");

-- AddForeignKey
ALTER TABLE "TestDataSet" ADD CONSTRAINT "TestDataSet_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestDataSet" ADD CONSTRAINT "TestDataSet_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
