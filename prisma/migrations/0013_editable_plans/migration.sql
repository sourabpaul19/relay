-- Plans move from the code into the database, so they can be edited in the admin console.
CREATE TABLE "Plan" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "tagline" TEXT NOT NULL DEFAULT '',
    "price" INTEGER NOT NULL,
    "gst" BOOLEAN NOT NULL DEFAULT true,
    "maxWorkspaces" INTEGER NOT NULL,
    "maxSeats" INTEGER NOT NULL,
    "maxContacts" INTEGER NOT NULL,
    "maxBroadcasts" INTEGER NOT NULL,
    "whiteLabel" BOOLEAN NOT NULL DEFAULT false,
    "extras" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "popular" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Plan_pkey" PRIMARY KEY ("id")
);
INSERT INTO "Plan" ("id", "name", "tagline", "price", "maxWorkspaces", "maxSeats", "maxContacts", "maxBroadcasts", "whiteLabel", "extras", "popular", "sort") VALUES
    ('trial', 'Free trial', '14 days, no card needed', 0, 1, 3, 1000, 500, false, ARRAY[]::TEXT[], false, 0),
    ('starter', 'Starter', 'For a single small business', 999, 1, 3, 2500, 5000, false, ARRAY['Shared inbox, pipeline, automations'], false, 1),
    ('growth', 'Growth', 'For growing teams', 2499, 3, 10, 15000, 30000, false, ARRAY['Analytics dashboard', 'Scheduled broadcasts'], true, 2),
    ('agency', 'Agency', 'Manage many client accounts', 6999, 25, 60, 150000, 250000, true, ARRAY['Priority support'], false, 3);

-- Relay creates the matching plans in Razorpay itself. Their price can't change there, so each price
-- gets its own row, and older rows still say what existing subscribers pay.
CREATE TABLE "RazorpayPlan" (
    "id" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RazorpayPlan_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RazorpayPlan_mode_planId_amount_idx" ON "RazorpayPlan"("mode", "planId", "amount");
ALTER TABLE "RazorpayPlan" ADD CONSTRAINT "RazorpayPlan_planId_fkey" FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The Razorpay plan an account's subscription is on, which is the price it pays.
ALTER TABLE "Account" ADD COLUMN "razorpayPlanId" TEXT;

-- Subscriptions swapped for a new one. Late events from them are ignored, and a failed cancel is tried again.
CREATE TABLE "ReplacedSubscription" (
    "id" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "cancelledAt" TIMESTAMP(3),
    "triedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReplacedSubscription_pkey" PRIMARY KEY ("id")
);

-- Plan IDs are no longer typed in by hand. Subscriptions carry their plan in their notes, so none lose it.
ALTER TABLE "RazorpayKeys" DROP COLUMN "planStarter", DROP COLUMN "planGrowth", DROP COLUMN "planAgency";
