-- WhatsApp messages to the customer when an appointment is booked, moved or cancelled.
ALTER TABLE "Workspace" ADD COLUMN "apptUpdatesOn" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "apptUpdateTemplateId" TEXT;

-- When a follow-up was ticked off, so the "Done" list doesn't depend on when it was created.
ALTER TABLE "Task" ADD COLUMN "doneAt" TIMESTAMP(3);
UPDATE "Task" SET "doneAt" = "createdAt" WHERE "done";
