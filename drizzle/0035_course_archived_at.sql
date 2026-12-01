ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "archived_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "students_choose_class" boolean DEFAULT false NOT NULL;
