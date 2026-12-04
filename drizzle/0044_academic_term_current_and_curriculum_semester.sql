ALTER TABLE "academic_terms" ADD COLUMN IF NOT EXISTS "is_current" boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "academic_terms_single_current_uq" ON "academic_terms" ("is_current") WHERE "is_current" = true;
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "curriculum_semester" integer;
--> statement-breakpoint
ALTER TABLE "courses" DROP CONSTRAINT IF EXISTS "courses_curriculum_semester_check";
--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_curriculum_semester_check" CHECK ("curriculum_semester" IS NULL OR ("curriculum_semester" >= 1 AND "curriculum_semester" <= 8));
