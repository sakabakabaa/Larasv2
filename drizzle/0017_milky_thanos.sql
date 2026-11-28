ALTER TABLE "submissions" ADD COLUMN "element_answers" jsonb;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "draft_answers" jsonb;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "draft_saved_at" timestamp with time zone;