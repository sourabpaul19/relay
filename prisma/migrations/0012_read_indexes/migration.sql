-- The unread badge is counted on every page and every live update. Only a few chats are unread at
-- any moment, so an index of just those answers it without reading all of a workspace's contacts.
CREATE INDEX "Contact_workspaceId_unread_idx" ON "Contact"("workspaceId") WHERE "unread" > 0;

-- "Messages in the last 24 hours" on the admin overview read the whole table. Messages are stored
-- in time order, so a BRIN index (a few kB, almost free to keep up to date) finds the recent part.
CREATE INDEX "Message_createdAt_idx" ON "Message" USING BRIN ("createdAt");
