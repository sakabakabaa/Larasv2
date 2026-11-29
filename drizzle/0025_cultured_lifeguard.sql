CREATE TABLE "ai_batch_limits" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"target_id" text,
	"course_daily_limit" integer DEFAULT 200 NOT NULL,
	"lecturer_daily_limit" integer DEFAULT 500 NOT NULL,
	"daily_item_limit" integer DEFAULT 200 NOT NULL,
	"updated_by_id" text,
	"updated_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_batch_limits_scope_check" CHECK ("ai_batch_limits"."scope" IN ('global', 'course', 'lecturer'))
);
--> statement-breakpoint
CREATE TABLE "ai_grading_batch_items" (
	"id" text PRIMARY KEY NOT NULL,
	"batch_id" text NOT NULL,
	"course_id" text NOT NULL,
	"assignment_id" text NOT NULL,
	"submission_id" text NOT NULL,
	"anonymous_ref" text NOT NULL,
	"request_index" integer DEFAULT 0 NOT NULL,
	"submission_revision" integer DEFAULT 1 NOT NULL,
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
	CONSTRAINT "ai_grading_batch_items_status_check" CHECK ("ai_grading_batch_items"."status" IN ('queued', 'running', 'succeeded', 'failed', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "ai_grading_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"assignment_id" text NOT NULL,
	"initiated_by_id" text,
	"initiated_by_name" text NOT NULL,
	"initiator_role" text DEFAULT 'dosen' NOT NULL,
	"model" text DEFAULT 'gemini-4-hydrogen' NOT NULL,
	"provider_batch_name" text,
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
	CONSTRAINT "ai_grading_batches_status_check" CHECK ("ai_grading_batches"."status" IN ('queued', 'running', 'completed', 'partly_failed', 'failed', 'cancelled')),
	CONSTRAINT "ai_grading_batches_lang_check" CHECK ("ai_grading_batches"."course_language" IN ('en', 'id'))
);
--> statement-breakpoint
ALTER TABLE "ai_batch_limits" ADD CONSTRAINT "ai_batch_limits_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_grading_batch_items" ADD CONSTRAINT "ai_grading_batch_items_batch_id_ai_grading_batches_id_fk" FOREIGN KEY ("batch_id") REFERENCES "public"."ai_grading_batches"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_grading_batch_items" ADD CONSTRAINT "ai_grading_batch_items_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_grading_batch_items" ADD CONSTRAINT "ai_grading_batch_items_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_grading_batch_items" ADD CONSTRAINT "ai_grading_batch_items_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_grading_batches" ADD CONSTRAINT "ai_grading_batches_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_grading_batches" ADD CONSTRAINT "ai_grading_batches_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_grading_batches" ADD CONSTRAINT "ai_grading_batches_initiated_by_id_users_id_fk" FOREIGN KEY ("initiated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_batch_limits_scope_target_idx" ON "ai_batch_limits" USING btree ("scope","target_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_grading_batch_items_batch_ref_uq" ON "ai_grading_batch_items" USING btree ("batch_id","anonymous_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_grading_batch_items_batch_sub_uq" ON "ai_grading_batch_items" USING btree ("batch_id","submission_id");--> statement-breakpoint
CREATE INDEX "ai_grading_batch_items_batch_id_idx" ON "ai_grading_batch_items" USING btree ("batch_id");--> statement-breakpoint
CREATE INDEX "ai_grading_batch_items_submission_id_idx" ON "ai_grading_batch_items" USING btree ("submission_id");--> statement-breakpoint
CREATE INDEX "ai_grading_batches_course_id_idx" ON "ai_grading_batches" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "ai_grading_batches_assignment_id_idx" ON "ai_grading_batches" USING btree ("assignment_id");--> statement-breakpoint
CREATE INDEX "ai_grading_batches_status_idx" ON "ai_grading_batches" USING btree ("status");--> statement-breakpoint
CREATE INDEX "ai_grading_batches_usage_day_idx" ON "ai_grading_batches" USING btree ("usage_day");