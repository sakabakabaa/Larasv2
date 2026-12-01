ALTER TABLE "lessons" ADD COLUMN IF NOT EXISTS "objectives" jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN IF NOT EXISTS "lecturer_notes" text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE "lessons" ADD COLUMN IF NOT EXISTS "outcome_codes" jsonb NOT NULL DEFAULT '[]'::jsonb;
