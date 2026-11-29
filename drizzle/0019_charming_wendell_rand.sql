CREATE TABLE "gradebook_columns" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"source_type" text NOT NULL,
	"source_id" text,
	"title" text NOT NULL,
	"component_code" text,
	"max_points" real DEFAULT 100 NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"locked" boolean DEFAULT false NOT NULL,
	"include_in_total" boolean DEFAULT true NOT NULL,
	"due_date" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gradebook_columns_source_type_check" CHECK ("gradebook_columns"."source_type" IN ('assignment', 'live_session', 'attendance', 'manual')),
	CONSTRAINT "gradebook_columns_max_points_check" CHECK ("gradebook_columns"."max_points" > 0)
);
--> statement-breakpoint
CREATE TABLE "gradebook_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"column_id" text NOT NULL,
	"student_id" text NOT NULL,
	"score" real,
	"status" text DEFAULT 'normal' NOT NULL,
	"note" text,
	"updated_by_id" text,
	"updated_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "gradebook_entries_status_check" CHECK ("gradebook_entries"."status" IN ('normal', 'missing', 'excused'))
);
--> statement-breakpoint
ALTER TABLE "gradebook_columns" ADD CONSTRAINT "gradebook_columns_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gradebook_entries" ADD CONSTRAINT "gradebook_entries_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gradebook_entries" ADD CONSTRAINT "gradebook_entries_column_id_gradebook_columns_id_fk" FOREIGN KEY ("column_id") REFERENCES "public"."gradebook_columns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gradebook_entries" ADD CONSTRAINT "gradebook_entries_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gradebook_entries" ADD CONSTRAINT "gradebook_entries_updated_by_id_users_id_fk" FOREIGN KEY ("updated_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gradebook_columns_course_id_idx" ON "gradebook_columns" USING btree ("course_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gradebook_columns_course_source_uq" ON "gradebook_columns" USING btree ("course_id","source_type","source_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gradebook_entries_column_student_uq" ON "gradebook_entries" USING btree ("column_id","student_id");--> statement-breakpoint
CREATE INDEX "gradebook_entries_course_id_idx" ON "gradebook_entries" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "gradebook_entries_student_id_idx" ON "gradebook_entries" USING btree ("student_id");