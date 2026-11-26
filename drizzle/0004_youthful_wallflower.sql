ALTER TABLE "live_sessions" ADD COLUMN "join_until" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "live_sessions"
SET "join_until" = CASE
  WHEN "start_time" ~* '^[0-9]{1,2}:[0-9]{2}[[:space:]]*(AM|PM)$'
    THEN to_timestamp("scheduled_date" || ' ' || "start_time", 'YYYY-MM-DD HH12:MI AM') + interval '15 minutes'
  WHEN "start_time" ~ '^[0-9]{1,2}:[0-9]{2}$'
    THEN to_timestamp("scheduled_date" || ' ' || "start_time", 'YYYY-MM-DD HH24:MI') + interval '15 minutes'
  ELSE "created_at" + interval '15 minutes'
END;--> statement-breakpoint
ALTER TABLE "live_attempts" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "audit_logs" DROP CONSTRAINT "audit_logs_category_check";--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_category_check" CHECK ("audit_logs"."category" IN ('auth', 'roster', 'grades', 'ai', 'support', 'live_class'));
