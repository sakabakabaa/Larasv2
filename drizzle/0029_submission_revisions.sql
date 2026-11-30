ALTER TABLE "submissions" ADD COLUMN IF NOT EXISTS "revision_requests" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN IF NOT EXISTS "extra_attempts" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "assignments" ADD COLUMN IF NOT EXISTS "archived_at" timestamp with time zone;
