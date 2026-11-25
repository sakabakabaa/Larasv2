CREATE TABLE "ai_usage_daily" (
	"id" text PRIMARY KEY NOT NULL,
	"lecturer_id" text NOT NULL,
	"feature" text NOT NULL,
	"day" text NOT NULL,
	"requests" integer DEFAULT 0 NOT NULL,
	"estimated_tokens" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN "owner_id" text;--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN "encrypted_api_key" text;--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN "api_key_hint" text;--> statement-breakpoint
ALTER TABLE "ai_settings" ADD COLUMN "default_provider_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_usage_daily_lecturer_feature_day_uq" ON "ai_usage_daily" USING btree ("lecturer_id","feature","day");