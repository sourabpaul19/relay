-- When someone proved they own their email address. Empty means not confirmed yet.
ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);

-- Everyone who signed up before this existed counts as confirmed, so nobody is interrupted.
UPDATE "User" SET "emailVerifiedAt" = CURRENT_TIMESTAMP;
