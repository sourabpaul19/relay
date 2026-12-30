-- Who each broadcast goes to is fixed when it starts, one row per person. That makes it possible to
-- retry single messages, skip people who opt out halfway, and show each person's result.
ALTER TABLE "Broadcast" ADD COLUMN "audience" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Broadcast" ADD COLUMN "preparedAt" TIMESTAMP(3);

CREATE TABLE "BroadcastRecipient" (
    "broadcastId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "retryAt" TIMESTAMP(3),
    "error" TEXT,
    CONSTRAINT "BroadcastRecipient_pkey" PRIMARY KEY ("broadcastId", "contactId")
);
CREATE INDEX "BroadcastRecipient_broadcastId_status_idx" ON "BroadcastRecipient"("broadcastId", "status");
CREATE INDEX "BroadcastRecipient_contactId_idx" ON "BroadcastRecipient"("contactId");
CREATE INDEX "BroadcastRecipient_status_retryAt_idx" ON "BroadcastRecipient"("status", "retryAt");
CREATE INDEX "Message_broadcastId_contactId_idx" ON "Message"("broadcastId", "contactId");

ALTER TABLE "BroadcastRecipient" ADD CONSTRAINT "BroadcastRecipient_broadcastId_fkey"
    FOREIGN KEY ("broadcastId") REFERENCES "Broadcast"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BroadcastRecipient" ADD CONSTRAINT "BroadcastRecipient_contactId_fkey"
    FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Broadcasts already sent: their recipients are whoever got a message.
INSERT INTO "BroadcastRecipient" ("broadcastId", "contactId", "status", "attempts")
SELECT DISTINCT "broadcastId", "contactId", 'done', 1 FROM "Message" WHERE "broadcastId" IS NOT NULL;
UPDATE "Broadcast" SET "preparedAt" = COALESCE("sentAt", "createdAt")
WHERE "status" NOT IN ('scheduled', 'queued', 'sending');
