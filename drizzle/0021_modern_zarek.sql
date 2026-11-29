CREATE TABLE "student_learning_profiles" (
	"id" text PRIMARY KEY NOT NULL,
	"student_id" text NOT NULL,
	"goals" text DEFAULT '' NOT NULL,
	"prior_experience" text DEFAULT '' NOT NULL,
	"confidence" integer DEFAULT 3 NOT NULL,
	"preferred_explanation_language" text DEFAULT 'id' NOT NULL,
	"support_style" text DEFAULT 'step_by_step' NOT NULL,
	"shared_with_lecturer" boolean DEFAULT false NOT NULL,
	"shared_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "student_learning_profiles_student_id_unique" UNIQUE("student_id"),
	CONSTRAINT "student_learning_profiles_confidence_check" CHECK ("student_learning_profiles"."confidence" >= 1 AND "student_learning_profiles"."confidence" <= 5),
	CONSTRAINT "student_learning_profiles_lang_check" CHECK ("student_learning_profiles"."preferred_explanation_language" IN ('id', 'en', 'bilingual')),
	CONSTRAINT "student_learning_profiles_style_check" CHECK ("student_learning_profiles"."support_style" IN ('step_by_step', 'examples_first', 'practice_heavy', 'concise_summary'))
);
--> statement-breakpoint
ALTER TABLE "student_learning_profiles" ADD CONSTRAINT "student_learning_profiles_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;