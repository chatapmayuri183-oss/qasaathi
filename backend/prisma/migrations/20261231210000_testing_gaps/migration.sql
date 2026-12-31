-- AlterTable
ALTER TABLE "Bug" ADD COLUMN     "foundBy" TEXT NOT NULL DEFAULT 'TESTING',
ADD COLUMN     "missedNote" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "missedReason" TEXT;

-- AlterTable
ALTER TABLE "Requirement" ADD COLUMN     "documentId" TEXT;

-- AlterTable
ALTER TABLE "TestCase" ADD COLUMN     "recheck" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "TestingPoint" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "codes" JSONB NOT NULL DEFAULT '[]',
    "byAi" BOOLEAN NOT NULL DEFAULT false,
    "state" TEXT NOT NULL DEFAULT 'OPEN',
    "reason" TEXT NOT NULL DEFAULT '',
    "decidedById" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TestingPoint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TestingPoint_projectId_key_key" ON "TestingPoint"("projectId", "key");

-- AddForeignKey
ALTER TABLE "Requirement" ADD CONSTRAINT "Requirement_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestingPoint" ADD CONSTRAINT "TestingPoint_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestingPoint" ADD CONSTRAINT "TestingPoint_decidedById_fkey" FOREIGN KEY ("decidedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

