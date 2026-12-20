-- A broadcast is sent by one run at a time. The run holds this lease and renews it after each
-- batch; when a run stops early (time limit on Vercel, a crash), the lease runs out and the
-- scheduler resumes the broadcast where it stopped.
ALTER TABLE "Broadcast" ADD COLUMN "lockedUntil" TIMESTAMP(3);
