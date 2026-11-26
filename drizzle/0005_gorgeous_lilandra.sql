ALTER TABLE "live_sessions" ADD COLUMN "ends_at" timestamp with time zone;
--> statement-breakpoint
-- Existing sessions keep a generous window from the already-persisted join deadline.
-- This deliberately avoids parsing legacy local date/time strings during migration.
UPDATE "live_sessions" SET "ends_at" = "join_until" + interval '60 minutes' WHERE "ends_at" IS NULL;
--> statement-breakpoint
ALTER TABLE "live_sessions" ALTER COLUMN "ends_at" SET DEFAULT (now() + interval '60 minutes');
--> statement-breakpoint
ALTER TABLE "live_sessions" ALTER COLUMN "ends_at" SET NOT NULL;
