CREATE TABLE "gradebook_change_sets" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"title" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'pending_approval' NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by_id" text,
	"created_by_name" text DEFAULT '' NOT NULL,
	"reviewed_by_id" text,
	"reviewed_by_name" text,
	"reviewed_at" timestamp with time zone,
	"applied_at" timestamp with time zone,
	"reverted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gradebook_change_sets_status_check" CHECK ("gradebook_change_sets"."status" IN ('draft', 'pending_approval', 'applied', 'reverted', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "gradebook_events" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"change_set_id" text,
	"event_type" text NOT NULL,
	"actor_id" text,
	"actor_name" text DEFAULT '' NOT NULL,
	"actor_role" text DEFAULT 'dosen' NOT NULL,
	"summary" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gradebook_columns" ADD COLUMN "kind" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "gradebook_columns" ADD COLUMN "weight" real;--> statement-breakpoint
ALTER TABLE "gradebook_columns" ADD COLUMN "bonus_max" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "gradebook_columns" ADD COLUMN "attendance_credit" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "gradebook_change_sets" ADD CONSTRAINT "gradebook_change_sets_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gradebook_change_sets" ADD CONSTRAINT "gradebook_change_sets_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gradebook_change_sets" ADD CONSTRAINT "gradebook_change_sets_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gradebook_events" ADD CONSTRAINT "gradebook_events_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gradebook_events" ADD CONSTRAINT "gradebook_events_change_set_id_gradebook_change_sets_id_fk" FOREIGN KEY ("change_set_id") REFERENCES "public"."gradebook_change_sets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gradebook_events" ADD CONSTRAINT "gradebook_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gradebook_change_sets_course_id_idx" ON "gradebook_change_sets" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "gradebook_change_sets_status_idx" ON "gradebook_change_sets" USING btree ("status");--> statement-breakpoint
CREATE INDEX "gradebook_events_course_id_idx" ON "gradebook_events" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "gradebook_events_created_at_idx" ON "gradebook_events" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "gradebook_columns" ADD CONSTRAINT "gradebook_columns_kind_check" CHECK ("gradebook_columns"."kind" IN ('assignment', 'quiz', 'exam', 'participation', 'attendance', 'bonus', 'manual'));--> statement-breakpoint
ALTER TABLE "gradebook_columns" ADD CONSTRAINT "gradebook_columns_bonus_max_check" CHECK ("gradebook_columns"."bonus_max" >= 0);--> statement-breakpoint
ALTER TABLE "gradebook_columns" ADD CONSTRAINT "gradebook_columns_attendance_credit_check" CHECK ("gradebook_columns"."attendance_credit" >= 0);