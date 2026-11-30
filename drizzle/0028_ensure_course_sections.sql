CREATE TABLE IF NOT EXISTS "course_sections" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "attendance_sessions" ADD COLUMN IF NOT EXISTS "section_id" text;--> statement-breakpoint
ALTER TABLE "enrollments" ADD COLUMN IF NOT EXISTS "section_id" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN IF NOT EXISTS "section_id" text;--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'course_sections_course_id_courses_id_fk') THEN
		ALTER TABLE "course_sections" ADD CONSTRAINT "course_sections_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "course_sections_course_name_uq" ON "course_sections" USING btree ("course_id",lower("name"));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "course_sections_course_id_idx" ON "course_sections" USING btree ("course_id");--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'attendance_sessions_section_id_course_sections_id_fk') THEN
		ALTER TABLE "attendance_sessions" ADD CONSTRAINT "attendance_sessions_section_id_course_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."course_sections"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'enrollments_section_id_course_sections_id_fk') THEN
		ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_section_id_course_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."course_sections"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
	IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'live_sessions_section_id_course_sections_id_fk') THEN
		ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_section_id_course_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."course_sections"("id") ON DELETE set null ON UPDATE no action;
	END IF;
END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "enrollments_section_id_idx" ON "enrollments" USING btree ("section_id");
