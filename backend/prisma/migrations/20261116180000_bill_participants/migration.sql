-- Who was present when an open bill was started.
ALTER TABLE "expenses" ADD COLUMN "draft_participant_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
