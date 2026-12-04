ALTER TABLE "course_files" DROP CONSTRAINT IF EXISTS "course_files_visibility_check";
--> statement-breakpoint
ALTER TABLE "course_files" ADD CONSTRAINT "course_files_visibility_check" CHECK ("visibility" IN ('all', 'sections', 'activities_only', 'lecturer_only'));
