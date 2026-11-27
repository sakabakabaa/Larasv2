CREATE TABLE IF NOT EXISTS "error_events" (
	"id" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"route" text NOT NULL,
	"method" text NOT NULL,
	"status" integer NOT NULL,
	"request_id" text,
	"error_code" text,
	"summary" text NOT NULL,
	"occurrences" integer DEFAULT 1 NOT NULL,
	"redacted_user_id" text,
	"user_role" text,
	"linked_user_id" text,
	"linked_ticket_id" text,
	"ai_provider_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "error_events" DROP CONSTRAINT IF EXISTS "error_events_source_check";--> statement-breakpoint
ALTER TABLE "error_events" ADD CONSTRAINT "error_events_source_check" CHECK ("error_events"."source" IN ('server', 'client'));--> statement-breakpoint
ALTER TABLE "error_events" DROP CONSTRAINT IF EXISTS "error_events_linked_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "error_events" ADD CONSTRAINT "error_events_linked_user_id_users_id_fk" FOREIGN KEY ("linked_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "error_events" DROP CONSTRAINT IF EXISTS "error_events_linked_ticket_id_guest_support_threads_id_fk";--> statement-breakpoint
ALTER TABLE "error_events" ADD CONSTRAINT "error_events_linked_ticket_id_guest_support_threads_id_fk" FOREIGN KEY ("linked_ticket_id") REFERENCES "public"."guest_support_threads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "error_events_created_at_idx" ON "error_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "error_events_status_idx" ON "error_events" USING btree ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "error_events_linked_user_id_idx" ON "error_events" USING btree ("linked_user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "error_events_linked_ticket_id_idx" ON "error_events" USING btree ("linked_ticket_id");