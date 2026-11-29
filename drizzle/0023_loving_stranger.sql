CREATE TABLE "course_folder_snapshots" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"folder_id" text,
	"label" text NOT NULL,
	"file_count" integer DEFAULT 0 NOT NULL,
	"manifest" jsonb NOT NULL,
	"created_by_id" text,
	"created_by_name" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "course_folder_snapshots" ADD CONSTRAINT "course_folder_snapshots_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_folder_snapshots" ADD CONSTRAINT "course_folder_snapshots_folder_id_course_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."course_folders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_folder_snapshots" ADD CONSTRAINT "course_folder_snapshots_created_by_id_users_id_fk" FOREIGN KEY ("created_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_folder_snapshots_course_folder_idx" ON "course_folder_snapshots" USING btree ("course_id","folder_id");