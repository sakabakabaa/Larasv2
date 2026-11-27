CREATE TABLE IF NOT EXISTS "personal_calendar_events" (
	"id" text PRIMARY KEY NOT NULL,
	"owner_user_id" text NOT NULL,
	"course_id" text,
	"title" text NOT NULL,
	"category" text DEFAULT 'study' NOT NULL,
	"event_date" text NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL,
	"all_day" boolean DEFAULT false NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"completed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "personal_calendar_events" DROP CONSTRAINT IF EXISTS "personal_calendar_events_category_check";--> statement-breakpoint
ALTER TABLE "personal_calendar_events" ADD CONSTRAINT "personal_calendar_events_category_check" CHECK ("personal_calendar_events"."category" IN ('study', 'reminder', 'meeting'));--> statement-breakpoint
ALTER TABLE "personal_calendar_events" DROP CONSTRAINT IF EXISTS "personal_calendar_events_owner_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "personal_calendar_events" ADD CONSTRAINT "personal_calendar_events_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "personal_calendar_events" DROP CONSTRAINT IF EXISTS "personal_calendar_events_course_id_courses_id_fk";--> statement-breakpoint
ALTER TABLE "personal_calendar_events" ADD CONSTRAINT "personal_calendar_events_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "personal_calendar_events_owner_idx" ON "personal_calendar_events" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "personal_calendar_events_owner_date_idx" ON "personal_calendar_events" USING btree ("owner_user_id","event_date");
