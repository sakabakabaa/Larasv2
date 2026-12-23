CREATE INDEX IF NOT EXISTS "course_files_folder_id_idx" ON "course_files" ("folder_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "chat_threads_student_id_idx" ON "chat_threads" ("student_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_sessions_section_id_idx" ON "live_sessions" ("section_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_grading_batches_initiated_by_idx" ON "ai_grading_batches" ("initiated_by_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "live_ai_batches_initiated_by_idx" ON "live_ai_grading_batches" ("initiated_by_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "course_folders_parent_id_idx" ON "course_folders" ("parent_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "attendance_sessions_section_id_idx" ON "attendance_sessions" ("section_id");
