-- Customers who bring their own Meta app get their own webhook address, checked with their app secret.
ALTER TABLE "Workspace" ADD COLUMN "waAppSecret" TEXT;
ALTER TABLE "Workspace" ADD COLUMN "waWebhookVerifiedAt" TIMESTAMP(3);
ALTER TABLE "Workspace" ADD COLUMN "waWebhookLastAt" TIMESTAMP(3);

-- Razorpay keys are managed in the admin console, one set for test and one for live.
CREATE TABLE "RazorpayKeys" (
    "mode" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "keySecret" TEXT NOT NULL,
    "webhookSecret" TEXT,
    "planStarter" TEXT,
    "planGrowth" TEXT,
    "planAgency" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RazorpayKeys_pkey" PRIMARY KEY ("mode")
);
CREATE TABLE "PlatformSetting" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformSetting_pkey" PRIMARY KEY ("key")
);

-- Test-mode money is kept apart from real money.
ALTER TABLE "Account" ADD COLUMN "razorpayMode" TEXT;
ALTER TABLE "Payment" ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'live';
