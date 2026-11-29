CREATE TABLE "lesson_plan_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"lesson_plan_id" text NOT NULL,
	"course_id" text NOT NULL,
	"section_id" text NOT NULL,
	"revision_number" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"change_note" text DEFAULT '' NOT NULL,
	"restored_from_revision" integer,
	"created_by_id" text,
	"created_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "lesson_plans" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"section_id" text NOT NULL,
	"week" integer DEFAULT 1 NOT NULL,
	"title" text DEFAULT '' NOT NULL,
	"objectives" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"activities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"materials" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"duration_minutes" integer DEFAULT 90 NOT NULL,
	"outcome_codes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"current_revision" integer DEFAULT 1 NOT NULL,
	"updated_by_id" text,
	"updated_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lesson_plans_duration_check" CHECK ("lesson_plans"."duration_minutes" >= 0 AND "lesson_plans"."duration_minutes" <= 1440)
);
--> statement-breakpoint
ALTER TABLE "lesson_plan_revisions" ADD CONSTRAINT "lesson_plan_revisions_lesson_plan_id_lesson_plans_id_fk" FOREIGN KEY ("lesson_plan_id") REFERENCES "public"."lesson_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_plan_revisions" ADD CONSTRAINT "lesson_plan_revisions_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_plan_revisions" ADD CONSTRAINT "lesson_plan_revisions_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_plans" ADD CONSTRAINT "lesson_plans_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_plans" ADD CONSTRAINT "lesson_plans_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lesson_plan_revisions_plan_rev_uq" ON "lesson_plan_revisions" USING btree ("lesson_plan_id","revision_number");--> statement-breakpoint
CREATE INDEX "lesson_plan_revisions_plan_id_idx" ON "lesson_plan_revisions" USING btree ("lesson_plan_id");--> statement-breakpoint
CREATE UNIQUE INDEX "lesson_plans_course_section_uq" ON "lesson_plans" USING btree ("course_id","section_id");--> statement-breakpoint
CREATE INDEX "lesson_plans_course_id_idx" ON "lesson_plans" USING btree ("course_id");