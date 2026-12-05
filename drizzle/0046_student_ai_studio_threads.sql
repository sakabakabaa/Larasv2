CREATE TABLE IF NOT EXISTS "student_ai_threads" (
  "id" text PRIMARY KEY NOT NULL,
  "student_id" text NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "course_id" text NOT NULL REFERENCES "courses"("id") ON DELETE cascade,
  "title" text DEFAULT 'New study session' NOT NULL,
  "mode" text DEFAULT 'assistant' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "student_ai_threads_student_course_idx" ON "student_ai_threads" ("student_id", "course_id", "updated_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "student_ai_threads_student_updated_idx" ON "student_ai_threads" ("student_id", "updated_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "student_ai_messages" (
  "id" text PRIMARY KEY NOT NULL,
  "thread_id" text NOT NULL REFERENCES "student_ai_threads"("id") ON DELETE cascade,
  "role" text NOT NULL,
  "mode" text DEFAULT 'assistant' NOT NULL,
  "text" text NOT NULL,
  "model_used" text,
  "sources" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "tools_used" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "practice_artifacts" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "socratic_guard_active" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "student_ai_messages_role_check" CHECK ("role" IN ('student', 'ai'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "student_ai_messages_thread_created_idx" ON "student_ai_messages" ("thread_id", "created_at");
