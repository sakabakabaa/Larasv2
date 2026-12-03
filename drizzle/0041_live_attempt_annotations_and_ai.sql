ALTER TABLE "live_attempts" ADD COLUMN IF NOT EXISTS "annotations" jsonb;
--> statement-breakpoint
ALTER TABLE "live_attempts" ADD COLUMN IF NOT EXISTS "ai_draft" jsonb;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "live_ai_grading_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"session_id" text NOT NULL,
	"section_id" text,
	"initiated_by_id" text,
	"initiated_by_name" text NOT NULL,
	"initiator_role" text DEFAULT 'dosen' NOT NULL,
	"model" text DEFAULT 'gemini-4-hydrogen' NOT NULL,
	"provider_name" text,
	"status" text DEFAULT 'queued' NOT NULL,
	"course_language" text DEFAULT 'id' NOT NULL,
	"total_items" integer DEFAULT 0 NOT NULL,
	"eligible_count" integer DEFAULT 0 NOT NULL,
	"skipped_count" integer DEFAULT 0 NOT NULL,
	"succeeded_count" integer DEFAULT 0 NOT NULL,
	"failed_count" integer DEFAULT 0 NOT NULL,
	"flagged_count" integer DEFAULT 0 NOT NULL,
	"skip_breakdown" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"estimated_input_tokens" integer DEFAULT 0 NOT NULL,
	"estimated_output_tokens" integer DEFAULT 0 NOT NULL,
	"actual_input_tokens" integer DEFAULT 0 NOT NULL,
	"actual_output_tokens" integer DEFAULT 0 NOT NULL,
	"estimated_cost_usd" double precision DEFAULT 0 NOT NULL,
	"actual_cost_usd" double precision DEFAULT 0 NOT NULL,
	"error_message" text,
	"parent_batch_id" text,
	"idempotency_key" text,
	"usage_day" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_ai_grading_batches_status_check" CHECK ("status" IN ('queued', 'running', 'completed', 'partly_failed', 'failed', 'cancelled')),
	CONSTRAINT "live_ai_grading_batches_lang_check" CHECK ("course_language" IN ('en', 'id'))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "live_ai_grading_batch_items" (
	"id" text PRIMARY KEY NOT NULL,
	"batch_id" text NOT NULL,
	"course_id" text NOT NULL,
	"session_id" text NOT NULL,
	"student_id" text NOT NULL,
	"element_id" text NOT NULL,
	"anonymous_ref" text NOT NULL,
	"request_index" integer DEFAULT 0 NOT NULL,
	"attempt_revision" integer DEFAULT 0 NOT NULL,
	"content_hash" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"confidence_score" double precision,
	"confidence_level" text,
	"flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"processed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "live_ai_grading_batch_items_status_check" CHECK ("status" IN ('queued', 'running', 'succeeded', 'failed', 'cancelled'))
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_ai_grading_batches" ADD CONSTRAINT "live_ai_grading_batches_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_ai_grading_batches" ADD CONSTRAINT "live_ai_grading_batches_session_id_live_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."live_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_ai_grading_batches" ADD CONSTRAINT "live_ai_grading_batches_initiated_by_id_users_id_fk" FOREIGN KEY ("initiated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_ai_grading_batch_items" ADD CONSTRAINT "live_ai_grading_batch_items_batch_id_live_ai_grading_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."live_ai_grading_batches"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_ai_grading_batch_items" ADD CONSTRAINT "live_ai_grading_batch_items_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_ai_grading_batch_items" ADD CONSTRAINT "live_ai_grading_batch_items_session_id_live_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."live_sessions"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "live_ai_grading_batch_items" ADD CONSTRAINT "live_ai_grading_batch_items_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_ai_batches_course_id_idx" ON "live_ai_grading_batches" USING btree ("course_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_ai_batches_session_id_idx" ON "live_ai_grading_batches" USING btree ("session_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_ai_batches_status_idx" ON "live_ai_grading_batches" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_ai_batches_usage_day_idx" ON "live_ai_grading_batches" USING btree ("usage_day");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "live_ai_batch_items_batch_ref_uq" ON "live_ai_grading_batch_items" USING btree ("batch_id","anonymous_ref");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "live_ai_batch_items_batch_target_uq" ON "live_ai_grading_batch_items" USING btree ("batch_id","student_id","element_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_ai_batch_items_batch_id_idx" ON "live_ai_grading_batch_items" USING btree ("batch_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_ai_batch_items_session_student_idx" ON "live_ai_grading_batch_items" USING btree ("session_id","student_id");
