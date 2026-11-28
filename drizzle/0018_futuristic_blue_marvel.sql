CREATE TABLE "academic_calendar_events" (
	"id" text PRIMARY KEY NOT NULL,
	"term_id" text,
	"title" text NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text,
	"category" text NOT NULL,
	"exam_kind" text,
	"blocks_teaching" boolean DEFAULT false NOT NULL,
	"source_label" text,
	"source_url" text,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "academic_calendar_events_category_check" CHECK ("academic_calendar_events"."category" IN ('national_holiday', 'collective_leave', 'term_marker', 'exam_period', 'registration', 'graduation', 'other')),
	CONSTRAINT "academic_calendar_events_exam_kind_check" CHECK ("academic_calendar_events"."exam_kind" IS NULL OR "academic_calendar_events"."exam_kind" IN ('uts', 'uas'))
);
--> statement-breakpoint
CREATE TABLE "academic_terms" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"academic_year" text NOT NULL,
	"semester" text NOT NULL,
	"start_date" text NOT NULL,
	"end_date" text NOT NULL,
	"teaching_weeks" integer DEFAULT 16 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "academic_terms_semester_check" CHECK ("academic_terms"."semester" IN ('ganjil', 'genap')),
	CONSTRAINT "academic_terms_weeks_check" CHECK ("academic_terms"."teaching_weeks" >= 1 AND "academic_terms"."teaching_weeks" <= 24)
);
--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN "term_id" text;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "rps_week" integer;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "duration_minutes" integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "academic_calendar_events" ADD CONSTRAINT "academic_calendar_events_term_id_academic_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."academic_terms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "academic_calendar_events_term_id_idx" ON "academic_calendar_events" USING btree ("term_id");--> statement-breakpoint
CREATE INDEX "academic_calendar_events_start_date_idx" ON "academic_calendar_events" USING btree ("start_date");--> statement-breakpoint
CREATE UNIQUE INDEX "academic_terms_year_semester_uq" ON "academic_terms" USING btree ("academic_year","semester");--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_term_id_academic_terms_id_fk" FOREIGN KEY ("term_id") REFERENCES "public"."academic_terms"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "courses_term_id_idx" ON "courses" USING btree ("term_id");--> statement-breakpoint
ALTER TABLE "live_sessions" ADD CONSTRAINT "live_sessions_duration_check" CHECK ("live_sessions"."duration_minutes" >= 15 AND "live_sessions"."duration_minutes" <= 240);