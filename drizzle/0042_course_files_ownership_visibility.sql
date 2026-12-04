ALTER TABLE "course_files" ADD COLUMN IF NOT EXISTS "uploaded_by_id" text;
--> statement-breakpoint
ALTER TABLE "course_files" ADD COLUMN IF NOT EXISTS "uploaded_by_name" text;
--> statement-breakpoint
ALTER TABLE "course_files" ADD COLUMN IF NOT EXISTS "visibility" text DEFAULT 'all' NOT NULL;
--> statement-breakpoint
ALTER TABLE "course_files" ADD COLUMN IF NOT EXISTS "visible_section_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "course_files" ADD CONSTRAINT "course_files_uploaded_by_id_users_id_fk" FOREIGN KEY ("uploaded_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "course_files" ADD CONSTRAINT "course_files_visibility_check" CHECK ("visibility" IN ('all', 'sections', 'lecturer_only'));
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
UPDATE "course_files" AS cf
SET
  "uploaded_by_id" = c."lecturer_id",
  "uploaded_by_name" = COALESCE(u."name", c."instructor")
FROM "courses" AS c
LEFT JOIN "users" AS u ON u."id" = c."lecturer_id"
WHERE cf."course_id" = c."id"
  AND cf."uploaded_by_id" IS NULL;
