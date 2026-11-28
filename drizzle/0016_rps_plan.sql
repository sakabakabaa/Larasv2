ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "sub_cpmk_outcomes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "assessment_components" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "course_details" jsonb DEFAULT '{}'::jsonb NOT NULL;