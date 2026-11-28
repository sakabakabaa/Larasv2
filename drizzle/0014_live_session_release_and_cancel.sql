ALTER TABLE "live_sessions" DROP CONSTRAINT IF EXISTS "live_sessions_status_check";--> statement-breakpoint
ALTER TABLE "live_attempts" ADD COLUMN IF NOT EXISTS "graded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN IF NOT EXISTS "results_released_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_status_check" CHECK ("live_sessions"."status" IN ('draft', 'scheduled', 'live', 'completed', 'cancelled'));--> statement-breakpoint
UPDATE "live_sessions" SET "results_released_at" = "updated_at" WHERE "status" = 'completed' AND "results_released_at" IS NULL;