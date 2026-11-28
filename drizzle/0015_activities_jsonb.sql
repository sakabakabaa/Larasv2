ALTER TABLE "lessons" ADD COLUMN IF NOT EXISTS "activities" jsonb;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN IF NOT EXISTS "activities" jsonb;