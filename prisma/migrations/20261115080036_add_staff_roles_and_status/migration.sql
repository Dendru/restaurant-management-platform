-- CreateEnum
CREATE TYPE "StaffRole" AS ENUM ('OWNER', 'MANAGER', 'HOST');

-- AlterTable
ALTER TABLE "StaffUser" ADD COLUMN     "isActive" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "role" "StaffRole" NOT NULL DEFAULT 'MANAGER';

-- Backfill: existing accounts must never be left without an owner. Prefer the
-- seeded manager account; otherwise promote the earliest-created account.
-- This only updates role metadata and leaves credentials and history intact.
UPDATE "StaffUser"
SET "role" = 'OWNER'
WHERE "id" = COALESCE(
  (SELECT "id" FROM "StaffUser" WHERE "email" = 'manager@tablehouse.test' LIMIT 1),
  (SELECT "id" FROM "StaffUser" ORDER BY "createdAt" ASC, "id" ASC LIMIT 1)
);

-- CreateIndex
CREATE INDEX "StaffUser_role_isActive_idx" ON "StaffUser"("role", "isActive");
