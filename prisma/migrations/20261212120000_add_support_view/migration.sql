-- CreateTable
CREATE TABLE "SupportView" (
    "id" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "targetUserId" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "SupportView_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SupportView_adminId_startedAt_idx" ON "SupportView"("adminId", "startedAt");

-- CreateIndex
CREATE INDEX "SupportView_targetUserId_startedAt_idx" ON "SupportView"("targetUserId", "startedAt");

-- AddForeignKey
ALTER TABLE "SupportView" ADD CONSTRAINT "SupportView_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportView" ADD CONSTRAINT "SupportView_targetUserId_fkey" FOREIGN KEY ("targetUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
