-- WhatsApp Embedded Signup: how the number was connected, its two-step PIN and the customer's business portfolio.
ALTER TABLE "Workspace" ADD COLUMN "waConnectedVia" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "waPin" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "waBusinessId" TEXT;

-- Numbers connected before this release were all entered by hand.
UPDATE "Workspace" SET "waConnectedVia" = 'manual' WHERE "waPhoneNumberId" IS NOT NULL;
