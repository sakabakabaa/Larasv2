ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "course_id" text;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN IF NOT EXISTS "reactions" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_thread_reads" ADD COLUMN IF NOT EXISTS "last_read_at_ms" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "grade_releases" ADD COLUMN IF NOT EXISTS "action" text DEFAULT 'publish' NOT NULL;--> statement-breakpoint
ALTER TABLE "grade_releases" ADD COLUMN IF NOT EXISTS "details" text;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN IF NOT EXISTS "attachment_text" text;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN IF NOT EXISTS "link_url" text;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN IF NOT EXISTS "previous_grade_snapshot" jsonb;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_logs_course_id_idx" ON "audit_logs" USING btree ("course_id");