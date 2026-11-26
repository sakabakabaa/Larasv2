CREATE TABLE IF NOT EXISTS "support_internal_notes" (
	"id" text PRIMARY KEY NOT NULL,
	"ticket_id" text NOT NULL,
	"author_id" text,
	"author_name" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "guest_support_messages" DROP CONSTRAINT IF EXISTS "guest_support_messages_sender_role_check";--> statement-breakpoint
ALTER TABLE "guest_support_threads" ALTER COLUMN "token_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ALTER COLUMN "nim_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'guest' NOT NULL;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "pipeline_status" text DEFAULT 'baru' NOT NULL;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "assignee_id" text;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "category" text;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "subject" text;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "priority" text DEFAULT 'normal' NOT NULL;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "sla_due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "first_response_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "linked_user_id" text;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD COLUMN IF NOT EXISTS "linked_by_admin_id" text;--> statement-breakpoint
ALTER TABLE "support_internal_notes" DROP CONSTRAINT IF EXISTS "support_internal_notes_ticket_id_guest_support_threads_id_fk";--> statement-breakpoint
ALTER TABLE "support_internal_notes" ADD CONSTRAINT "support_internal_notes_ticket_id_guest_support_threads_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."guest_support_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_internal_notes" DROP CONSTRAINT IF EXISTS "support_internal_notes_author_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "support_internal_notes" ADD CONSTRAINT "support_internal_notes_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_internal_notes_ticket_id_idx" ON "support_internal_notes" USING btree ("ticket_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "support_internal_notes_created_at_idx" ON "support_internal_notes" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "guest_support_threads" DROP CONSTRAINT IF EXISTS "guest_support_threads_assignee_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD CONSTRAINT "guest_support_threads_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_support_threads" DROP CONSTRAINT IF EXISTS "guest_support_threads_linked_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD CONSTRAINT "guest_support_threads_linked_user_id_users_id_fk" FOREIGN KEY ("linked_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_support_threads" DROP CONSTRAINT IF EXISTS "guest_support_threads_linked_by_admin_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD CONSTRAINT "guest_support_threads_linked_by_admin_id_users_id_fk" FOREIGN KEY ("linked_by_admin_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "guest_support_threads_pipeline_status_idx" ON "guest_support_threads" USING btree ("pipeline_status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "guest_support_threads_assignee_id_idx" ON "guest_support_threads" USING btree ("assignee_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "guest_support_threads_linked_user_id_idx" ON "guest_support_threads" USING btree ("linked_user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "guest_support_threads_source_idx" ON "guest_support_threads" USING btree ("source");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "guest_support_threads_sla_due_at_idx" ON "guest_support_threads" USING btree ("sla_due_at");--> statement-breakpoint
ALTER TABLE "guest_support_messages" ADD CONSTRAINT "guest_support_messages_sender_role_check" CHECK ("guest_support_messages"."sender_role" IN ('guest', 'lecturer', 'dosen', 'mahasiswa', 'admin'));--> statement-breakpoint
ALTER TABLE "guest_support_threads" DROP CONSTRAINT IF EXISTS "guest_support_threads_source_check";--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD CONSTRAINT "guest_support_threads_source_check" CHECK ("guest_support_threads"."source" IN ('guest', 'in_app'));--> statement-breakpoint
ALTER TABLE "guest_support_threads" DROP CONSTRAINT IF EXISTS "guest_support_threads_pipeline_status_check";--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD CONSTRAINT "guest_support_threads_pipeline_status_check" CHECK ("guest_support_threads"."pipeline_status" IN ('baru', 'ditangani', 'menunggu_pengguna', 'selesai'));--> statement-breakpoint
ALTER TABLE "guest_support_threads" DROP CONSTRAINT IF EXISTS "guest_support_threads_priority_check";--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD CONSTRAINT "guest_support_threads_priority_check" CHECK ("guest_support_threads"."priority" IN ('low', 'normal', 'high', 'urgent'));--> statement-breakpoint
UPDATE "guest_support_threads" AS t
SET
  "pipeline_status" = CASE
    WHEN t."status" = 'resolved' THEN 'selesai'
    WHEN t."status" = 'held' THEN 'ditangani'
    WHEN EXISTS (
      SELECT 1 FROM "guest_support_messages" AS m
      WHERE m."thread_id" = t."id" AND m."sender_role" IN ('lecturer', 'admin')
    ) THEN 'menunggu_pengguna'
    ELSE 'baru'
  END,
  "linked_user_id" = COALESCE(t."linked_user_id", t."student_id"),
  "sla_due_at" = t."created_at" + INTERVAL '24 hours',
  "resolved_at" = CASE WHEN t."status" = 'resolved' THEN COALESCE(t."resolved_at", t."updated_at") ELSE t."resolved_at" END
WHERE t."sla_due_at" IS NULL;--> statement-breakpoint
UPDATE "guest_support_threads" AS t
SET "first_response_at" = (
  SELECT MIN(m."created_at")
  FROM "guest_support_messages" AS m
  WHERE m."thread_id" = t."id" AND m."sender_role" IN ('lecturer', 'admin')
)
WHERE t."first_response_at" IS NULL
  AND EXISTS (
    SELECT 1 FROM "guest_support_messages" AS m
    WHERE m."thread_id" = t."id" AND m."sender_role" IN ('lecturer', 'admin')
  );