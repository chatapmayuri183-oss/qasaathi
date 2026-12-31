-- CreateEnum
CREATE TYPE "MemberRole" AS ENUM ('LEAD', 'TESTER', 'DEVELOPER', 'VIEWER');

-- AlterTable
ALTER TABLE "ApiRequest" ADD COLUMN     "testCaseId" TEXT;

-- AlterTable
ALTER TABLE "AutomationRun" ADD COLUMN     "testRunId" TEXT;

-- AlterTable
ALTER TABLE "Bug" ADD COLUMN     "jiraCheckedAt" TIMESTAMP(3),
ADD COLUMN     "jiraKey" TEXT,
ADD COLUMN     "jiraStatus" TEXT,
ADD COLUMN     "jiraUrl" TEXT;

-- AlterTable
ALTER TABLE "ProjectMember" ADD COLUMN     "role" "MemberRole" NOT NULL DEFAULT 'TESTER';

-- AlterTable
ALTER TABLE "TestExecution" ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'MANUAL';

-- CreateTable
CREATE TABLE "ProjectInvite" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "MemberRole" NOT NULL DEFAULT 'TESTER',
    "tokenHash" TEXT NOT NULL,
    "invitedById" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CiToken" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "lastUsedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CiToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TestLink" (
    "projectId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "testCaseId" TEXT NOT NULL,

    CONSTRAINT "TestLink_pkey" PRIMARY KEY ("projectId","name")
);

-- CreateTable
CREATE TABLE "JiraConnection" (
    "projectId" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "projectKey" TEXT NOT NULL,
    "issueType" TEXT NOT NULL DEFAULT 'Bug',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "JiraConnection_pkey" PRIMARY KEY ("projectId")
);

-- CreateIndex
CREATE UNIQUE INDEX "ProjectInvite_tokenHash_key" ON "ProjectInvite"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectInvite_projectId_email_key" ON "ProjectInvite"("projectId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "CiToken_tokenHash_key" ON "CiToken"("tokenHash");

-- CreateIndex
CREATE INDEX "CiToken_projectId_idx" ON "CiToken"("projectId");

-- AddForeignKey
ALTER TABLE "ApiRequest" ADD CONSTRAINT "ApiRequest_testCaseId_fkey" FOREIGN KEY ("testCaseId") REFERENCES "TestCase"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectInvite" ADD CONSTRAINT "ProjectInvite_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectInvite" ADD CONSTRAINT "ProjectInvite_invitedById_fkey" FOREIGN KEY ("invitedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiToken" ADD CONSTRAINT "CiToken_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CiToken" ADD CONSTRAINT "CiToken_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestLink" ADD CONSTRAINT "TestLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TestLink" ADD CONSTRAINT "TestLink_testCaseId_fkey" FOREIGN KEY ("testCaseId") REFERENCES "TestCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "JiraConnection" ADD CONSTRAINT "JiraConnection_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The person who created a project leads it.
UPDATE "ProjectMember" m SET "role" = 'LEAD' FROM "Project" p WHERE p.id = m."projectId" AND p."createdById" = m."userId";
