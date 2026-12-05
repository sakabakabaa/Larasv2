ALTER TABLE "ai_settings" ADD COLUMN IF NOT EXISTS "quota_defaults" jsonb;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ai_lecturer_quotas" (
  "lecturer_id" text PRIMARY KEY NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "monthly_token_limit" integer,
  "monthly_generation_limit" integer,
  "note" text,
  "updated_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_usage_daily_day_idx" ON "ai_usage_daily" ("day");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "ai_usage_daily_lecturer_day_idx" ON "ai_usage_daily" ("lecturer_id", "day");
