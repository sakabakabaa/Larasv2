-- One grade book per class. gradebook_columns.section_id = NULL is the book of students without a class.
ALTER TABLE "course_sections" ADD COLUMN "gradebook_ready" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "course_sections" ADD COLUMN "assessment_components" jsonb;--> statement-breakpoint
ALTER TABLE "course_sections" ADD COLUMN "empty_cell_mode" text;--> statement-breakpoint
ALTER TABLE "course_sections" ADD CONSTRAINT "course_sections_empty_cell_mode_check" CHECK ("course_sections"."empty_cell_mode" IS NULL OR "course_sections"."empty_cell_mode" IN ('skip', 'zero'));--> statement-breakpoint
ALTER TABLE "gradebook_columns" ADD COLUMN "section_id" text;--> statement-breakpoint
ALTER TABLE "gradebook_columns" ADD COLUMN "origin_id" text;--> statement-breakpoint
-- No cascade: deleting a class must never silently delete its scores. Deferred so deleting a whole course still works.
ALTER TABLE "gradebook_columns" ADD CONSTRAINT "gradebook_columns_section_id_course_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."course_sections"("id") ON DELETE no action ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
DROP INDEX "gradebook_columns_course_source_uq";--> statement-breakpoint
CREATE UNIQUE INDEX "gradebook_columns_course_source_uq" ON "gradebook_columns" USING btree ("course_id","source_type","source_id") WHERE "gradebook_columns"."section_id" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "gradebook_columns_section_source_uq" ON "gradebook_columns" USING btree ("section_id","source_type","source_id") WHERE "gradebook_columns"."section_id" IS NOT NULL;--> statement-breakpoint
-- Every class with students gets its own copy of the course's columns.
INSERT INTO "gradebook_columns" ("id","course_id","section_id","origin_id","source_type","source_id","title","component_code","kind","weight","max_points","bonus_max","attendance_credit","sort_order","published","locked","include_in_total","due_date","created_at","updated_at")
SELECT c."id" || '--' || s."id", c."course_id", s."id", c."id", c."source_type", c."source_id", c."title", c."component_code", c."kind", c."weight", c."max_points", c."bonus_max", c."attendance_credit", c."sort_order", c."published", c."locked", c."include_in_total", c."due_date", c."created_at", c."updated_at"
FROM "gradebook_columns" c
JOIN "course_sections" s ON s."course_id" = c."course_id"
WHERE c."section_id" IS NULL
  AND EXISTS (SELECT 1 FROM "enrollments" e WHERE e."section_id" = s."id" AND e."status" = 'active')
  AND (
    c."source_type" <> 'live_session'
    OR EXISTS (
      SELECT 1 FROM "gradebook_entries" ge
      JOIN "enrollments" e ON e."course_id" = c."course_id" AND e."student_id" = ge."student_id" AND e."status" = 'active'
      WHERE ge."column_id" = c."id" AND e."section_id" = s."id"
    )
    OR NOT EXISTS (SELECT 1 FROM "live_sessions" ls WHERE ls."id" = c."source_id" AND ls."section_id" IS NOT NULL AND ls."section_id" <> s."id")
    AND (
      EXISTS (
        SELECT 1 FROM "live_attempts" la
        JOIN "enrollments" e ON e."course_id" = c."course_id" AND e."student_id" = la."student_id" AND e."status" = 'active'
        WHERE la."session_id" = c."source_id" AND e."section_id" = s."id"
      )
      OR NOT EXISTS (
        SELECT 1 FROM "live_attempts" la
        JOIN "enrollments" e ON e."course_id" = c."course_id" AND e."student_id" = la."student_id" AND e."status" = 'active'
        WHERE la."session_id" = c."source_id" AND e."section_id" IS NOT NULL
      )
    )
  );--> statement-breakpoint
-- Every score moves to the book of the student's class.
UPDATE "gradebook_entries" ge
SET "column_id" = nc."id"
FROM "enrollments" e, "gradebook_columns" nc
WHERE e."course_id" = ge."course_id"
  AND e."student_id" = ge."student_id"
  AND e."status" = 'active'
  AND e."section_id" IS NOT NULL
  AND nc."section_id" = e."section_id"
  AND nc."origin_id" = ge."column_id";--> statement-breakpoint
UPDATE "course_sections" s
SET "gradebook_ready" = true
WHERE EXISTS (SELECT 1 FROM "enrollments" e WHERE e."section_id" = s."id" AND e."status" = 'active');--> statement-breakpoint
-- The shared originals go only when they hold no score and nobody in the course is without a class.
DELETE FROM "gradebook_columns" c
WHERE c."section_id" IS NULL
  AND EXISTS (SELECT 1 FROM "course_sections" s WHERE s."course_id" = c."course_id" AND s."gradebook_ready")
  AND NOT EXISTS (SELECT 1 FROM "gradebook_entries" ge WHERE ge."column_id" = c."id")
  AND NOT EXISTS (SELECT 1 FROM "enrollments" e WHERE e."course_id" = c."course_id" AND e."status" = 'active' AND e."section_id" IS NULL);--> statement-breakpoint
SET CONSTRAINTS ALL IMMEDIATE;
