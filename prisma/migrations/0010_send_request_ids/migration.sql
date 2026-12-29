-- Every send from the app carries an id made in the browser. Repeating a request (a double click,
-- a retry after a dropped connection) finds the first one instead of sending again.
ALTER TABLE "Message" ADD COLUMN "requestId" TEXT;
ALTER TABLE "Broadcast" ADD COLUMN "requestId" TEXT;
CREATE UNIQUE INDEX "Message_workspaceId_requestId_key" ON "Message"("workspaceId", "requestId");
CREATE UNIQUE INDEX "Broadcast_workspaceId_requestId_key" ON "Broadcast"("workspaceId", "requestId");
