CREATE TABLE IF NOT EXISTS "credential_change_notices" (
	"id" text PRIMARY KEY NOT NULL,
	"target_user_id" text NOT NULL,
	"acted_by_admin_id" text,
	"acted_by_admin_name" text,
	"change_kind" text NOT NULL,
	"revert_token_hash" text NOT NULL,
	"previous_email" text,
	"previous_email_verified" boolean,
	"previous_recovery_email" text,
	"previous_recovery_email_verified" boolean,
	"previous_password_hash" text,
	"previous_password_hash_algo" text,
	"previous_status" text,
	"reason" text,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "credential_change_notices_kind_check" CHECK ("credential_change_notices"."change_kind" IN ('email', 'password', 'recovery_email', 'recovery_reset', 'deactivate'))
);
--> statement-breakpoint
ALTER TABLE "audit_logs" DROP CONSTRAINT IF EXISTS "audit_logs_category_check";--> statement-breakpoint
ALTER TABLE "guest_support_messages" DROP CONSTRAINT IF EXISTS "guest_support_messages_sender_role_check";--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN IF NOT EXISTS "acted_by_admin_id" text;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN IF NOT EXISTS "acted_by_admin_name" text;--> statement-breakpoint
ALTER TABLE "guest_support_messages" ADD COLUMN IF NOT EXISTS "acted_by_admin_id" text;--> statement-breakpoint
ALTER TABLE "guest_support_messages" ADD COLUMN IF NOT EXISTS "acted_by_admin_name" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "impersonating_user_id" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "impersonation_mode" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "impersonation_reason" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "impersonation_ticket_ref" text;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "impersonation_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "impersonation_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN IF NOT EXISTS "step_up_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN IF NOT EXISTS "last_acted_by_admin_id" text;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN IF NOT EXISTS "last_acted_by_admin_name" text;--> statement-breakpoint
ALTER TABLE "credential_change_notices" DROP CONSTRAINT IF EXISTS "credential_change_notices_target_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "credential_change_notices" ADD CONSTRAINT "credential_change_notices_target_user_id_users_id_fk" FOREIGN KEY ("target_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "credential_change_notices" DROP CONSTRAINT IF EXISTS "credential_change_notices_acted_by_admin_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "credential_change_notices" ADD CONSTRAINT "credential_change_notices_acted_by_admin_id_users_id_fk" FOREIGN KEY ("acted_by_admin_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "credential_change_notices_target_user_idx" ON "credential_change_notices" USING btree ("target_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "credential_change_notices_token_hash_uq" ON "credential_change_notices" USING btree ("revert_token_hash");--> statement-breakpoint
ALTER TABLE "sessions" DROP CONSTRAINT IF EXISTS "sessions_impersonating_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_impersonating_user_id_users_id_fk" FOREIGN KEY ("impersonating_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_impersonating_user_id_idx" ON "sessions" USING btree ("impersonating_user_id");--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_category_check" CHECK ("audit_logs"."category" IN ('auth', 'roster', 'grades', 'ai', 'support', 'live_class', 'admin', 'impersonation'));--> statement-breakpoint
ALTER TABLE "guest_support_messages" ADD CONSTRAINT "guest_support_messages_sender_role_check" CHECK ("guest_support_messages"."sender_role" IN ('guest', 'lecturer', 'admin'));--> statement-breakpoint
ALTER TABLE "sessions" DROP CONSTRAINT IF EXISTS "sessions_impersonation_mode_check";--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_impersonation_mode_check" CHECK ("sessions"."impersonation_mode" IS NULL OR "sessions"."impersonation_mode" IN ('view', 'full'));