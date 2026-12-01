ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "preferred_name" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "cohort_year" integer;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "avatar_tint" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "privacy_notice_version" text;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "privacy_notice_accepted_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "student_learning_profiles" ADD COLUMN IF NOT EXISTS "entry_cefr_level" text NOT NULL DEFAULT 'none';
--> statement-breakpoint
ALTER TABLE "student_learning_profiles" ADD COLUMN IF NOT EXISTS "onboarding_prompted_at" timestamp with time zone;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "student_learning_profiles"
    ADD CONSTRAINT "student_learning_profiles_cefr_check"
    CHECK ("entry_cefr_level" IN ('none', 'A1', 'A2', 'B1', 'B2'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "self_enroll_mode" text NOT NULL DEFAULT 'closed';
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "enroll_code" text;
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "enroll_closes_at" timestamp with time zone;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "courses"
    ADD CONSTRAINT "courses_self_enroll_mode_check"
    CHECK ("self_enroll_mode" IN ('closed', 'open', 'code_required'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
ALTER TABLE "course_sections" ADD COLUMN IF NOT EXISTS "capacity" integer;
--> statement-breakpoint
ALTER TABLE "course_sections" ADD COLUMN IF NOT EXISTS "schedule_note" text;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "course_sections"
    ADD CONSTRAINT "course_sections_capacity_check"
    CHECK ("capacity" IS NULL OR "capacity" >= 1);
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
