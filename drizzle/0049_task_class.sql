-- A task can belong to one class. NULL = every class in the course, which is what all existing tasks stay.
ALTER TABLE "assignments" ADD COLUMN "section_id" text;--> statement-breakpoint
-- No cascade and no "set null": removing a class must never delete its tasks or open them to everyone.
-- Deferred so deleting a whole course still works.
ALTER TABLE "assignments" ADD CONSTRAINT "assignments_section_id_course_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."course_sections"("id") ON DELETE no action ON UPDATE no action DEFERRABLE INITIALLY DEFERRED;--> statement-breakpoint
CREATE INDEX "assignments_section_id_idx" ON "assignments" USING btree ("section_id");
