-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN "notes" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "voidReason" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "voidedAt" DATETIME;
