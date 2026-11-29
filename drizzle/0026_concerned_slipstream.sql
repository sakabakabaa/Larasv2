CREATE TABLE "ai_agreement_events" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"assignment_id" text NOT NULL,
	"submission_id" text NOT NULL,
	"criterion_id" text NOT NULL,
	"criterion_title" text NOT NULL,
	"ai_chosen_level" text NOT NULL,
	"lecturer_final_level" text,
	"ai_points" integer DEFAULT 0 NOT NULL,
	"lecturer_points" integer,
	"action" text NOT NULL,
	"ai_confidence" integer DEFAULT 0 NOT NULL,
	"matrix_config_hash" text DEFAULT '' NOT NULL,
	"actor_id" text,
	"actor_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ai_agreement_events_action_check" CHECK ("ai_agreement_events"."action" IN ('accepted', 'edited', 'discarded'))
);
--> statement-breakpoint
CREATE TABLE "assignment_grading_rules" (
	"id" text PRIMARY KEY NOT NULL,
	"assignment_id" text NOT NULL,
	"rule_type" text NOT NULL,
	"criterion_id" text,
	"enabled" boolean DEFAULT true NOT NULL,
	"label" text NOT NULL,
	"params" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "assignment_grading_rules_type_check" CHECK ("assignment_grading_rules"."rule_type" IN ('late_penalty_per_day', 'cap_level_on_condition', 'require_elements', 'force_review_on_condition', 'block_on_condition'))
);
--> statement-breakpoint
CREATE TABLE "course_grading_settings" (
	"course_id" text PRIMARY KEY NOT NULL,
	"default_confidence_threshold" integer DEFAULT 70 NOT NULL,
	"updated_by_id" text,
	"updated_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "course_grading_settings_threshold_check" CHECK ("course_grading_settings"."default_confidence_threshold" >= 0 AND "course_grading_settings"."default_confidence_threshold" <= 100)
);
--> statement-breakpoint
CREATE TABLE "criterion_ai_traces" (
	"id" text PRIMARY KEY NOT NULL,
	"submission_id" text NOT NULL,
	"assignment_id" text NOT NULL,
	"course_id" text NOT NULL,
	"criterion_id" text NOT NULL,
	"criterion_title" text NOT NULL,
	"chosen_level" text NOT NULL,
	"original_chosen_level" text,
	"derived_points" integer DEFAULT 0 NOT NULL,
	"final_points" integer DEFAULT 0 NOT NULL,
	"max_points" integer DEFAULT 0 NOT NULL,
	"confidence" integer DEFAULT 0 NOT NULL,
	"one_line_reason" text DEFAULT '' NOT NULL,
	"evidence" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"linked_source_labels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"applied_rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"hard_flags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"routing_status" text DEFAULT 'ai_suggested' NOT NULL,
	"routing_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"second_pass_run" boolean DEFAULT false NOT NULL,
	"second_pass_chosen_level" text,
	"second_pass_agreed" boolean,
	"matrix_config_hash" text DEFAULT '' NOT NULL,
	"rubric_hash" text DEFAULT '' NOT NULL,
	"model_used" text,
	"provider_name" text,
	"review_status" text DEFAULT 'pending' NOT NULL,
	"lecturer_final_level" text,
	"lecturer_final_points" integer,
	"reviewed_by_id" text,
	"reviewed_by_name" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "criterion_ai_traces_route_check" CHECK ("criterion_ai_traces"."routing_status" IN ('ai_suggested', 'needs_review', 'blocked')),
	CONSTRAINT "criterion_ai_traces_review_status_check" CHECK ("criterion_ai_traces"."review_status" IN ('pending', 'accepted', 'edited', 'discarded')),
	CONSTRAINT "criterion_ai_traces_confidence_check" CHECK ("criterion_ai_traces"."confidence" >= 0 AND "criterion_ai_traces"."confidence" <= 100)
);
--> statement-breakpoint
CREATE TABLE "grading_context_links" (
	"id" text PRIMARY KEY NOT NULL,
	"matrix_id" text NOT NULL,
	"assignment_id" text NOT NULL,
	"criterion_id" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text NOT NULL,
	"role" text NOT NULL,
	"scope" jsonb,
	"estimated_tokens" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grading_context_links_source_type_check" CHECK ("grading_context_links"."source_type" IN ('rps_outcome', 'course_material', 'standard', 'lecturer_note')),
	CONSTRAINT "grading_context_links_role_check" CHECK ("grading_context_links"."role" IN ('judge_against', 'check_content', 'align_to'))
);
--> statement-breakpoint
CREATE TABLE "grading_context_matrices" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"assignment_id" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"confidence_threshold_override" integer,
	"lecturer_notes" jsonb DEFAULT '{"modelAnswer":"","sampleResponses":[],"includeCommonErrors":true}'::jsonb NOT NULL,
	"config_hash" text DEFAULT '' NOT NULL,
	"approved_by_id" text,
	"approved_by_name" text,
	"approved_at" timestamp with time zone,
	"proposed_at" timestamp with time zone,
	"proposed_by_model" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grading_context_matrices_assignment_id_unique" UNIQUE("assignment_id"),
	CONSTRAINT "grading_context_matrices_status_check" CHECK ("grading_context_matrices"."status" IN ('draft', 'proposed', 'approved', 'approved_rubric_only')),
	CONSTRAINT "grading_context_matrices_threshold_check" CHECK ("grading_context_matrices"."confidence_threshold_override" IS NULL OR ("grading_context_matrices"."confidence_threshold_override" >= 0 AND "grading_context_matrices"."confidence_threshold_override" <= 100))
);
--> statement-breakpoint
CREATE TABLE "grading_standards" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text,
	"code" text NOT NULL,
	"title" text NOT NULL,
	"title_id" text,
	"category" text DEFAULT 'custom' NOT NULL,
	"level" text,
	"skill" text,
	"description_en" text DEFAULT '' NOT NULL,
	"description_id" text DEFAULT '' NOT NULL,
	"descriptors" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"descriptors_id" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_by_id" text,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "grading_standards_category_check" CHECK ("grading_standards"."category" IN ('cefr', 'custom'))
);
--> statement-breakpoint
ALTER TABLE "ai_agreement_events" ADD CONSTRAINT "ai_agreement_events_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_agreement_events" ADD CONSTRAINT "ai_agreement_events_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_agreement_events" ADD CONSTRAINT "ai_agreement_events_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_agreement_events" ADD CONSTRAINT "ai_agreement_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "assignment_grading_rules" ADD CONSTRAINT "assignment_grading_rules_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_grading_settings" ADD CONSTRAINT "course_grading_settings_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_grading_settings" ADD CONSTRAINT "course_grading_settings_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criterion_ai_traces" ADD CONSTRAINT "criterion_ai_traces_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criterion_ai_traces" ADD CONSTRAINT "criterion_ai_traces_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criterion_ai_traces" ADD CONSTRAINT "criterion_ai_traces_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "criterion_ai_traces" ADD CONSTRAINT "criterion_ai_traces_reviewed_by_id_users_id_fk" FOREIGN KEY ("reviewed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_context_links" ADD CONSTRAINT "grading_context_links_matrix_id_grading_context_matrices_id_fk" FOREIGN KEY ("matrix_id") REFERENCES "public"."grading_context_matrices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_context_links" ADD CONSTRAINT "grading_context_links_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_context_matrices" ADD CONSTRAINT "grading_context_matrices_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_context_matrices" ADD CONSTRAINT "grading_context_matrices_assignment_id_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assignments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_context_matrices" ADD CONSTRAINT "grading_context_matrices_approved_by_id_users_id_fk" FOREIGN KEY ("approved_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_standards" ADD CONSTRAINT "grading_standards_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_standards" ADD CONSTRAINT "grading_standards_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_agreement_events_course_id_idx" ON "ai_agreement_events" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "ai_agreement_events_assignment_id_idx" ON "ai_agreement_events" USING btree ("assignment_id");--> statement-breakpoint
CREATE INDEX "ai_agreement_events_created_at_idx" ON "ai_agreement_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "assignment_grading_rules_assignment_id_idx" ON "assignment_grading_rules" USING btree ("assignment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "criterion_ai_traces_sub_crit_uq" ON "criterion_ai_traces" USING btree ("submission_id","criterion_id");--> statement-breakpoint
CREATE INDEX "criterion_ai_traces_assignment_id_idx" ON "criterion_ai_traces" USING btree ("assignment_id");--> statement-breakpoint
CREATE INDEX "criterion_ai_traces_course_id_idx" ON "criterion_ai_traces" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "grading_context_links_matrix_id_idx" ON "grading_context_links" USING btree ("matrix_id");--> statement-breakpoint
CREATE INDEX "grading_context_links_assignment_id_idx" ON "grading_context_links" USING btree ("assignment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "grading_context_links_matrix_crit_src_uq" ON "grading_context_links" USING btree ("matrix_id","criterion_id","source_id");--> statement-breakpoint
CREATE INDEX "grading_context_matrices_course_id_idx" ON "grading_context_matrices" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "grading_standards_course_id_idx" ON "grading_standards" USING btree ("course_id");