-- The part of a grade's feedback that AI wrote. Lecturers see it, students never do.
ALTER TABLE "submissions" ADD COLUMN "ai_feedback" text;--> statement-breakpoint
ALTER TABLE "live_attempts" ADD COLUMN "ai_feedback" text;
