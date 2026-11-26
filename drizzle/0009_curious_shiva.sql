ALTER TABLE "ai_providers" ADD COLUMN IF NOT EXISTS "scope" text DEFAULT 'global' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_providers" ADD COLUMN IF NOT EXISTS "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "acted_by_admin_id" text;--> statement-breakpoint
ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "acted_by_admin_name" text;--> statement-breakpoint
ALTER TABLE "grade_releases" ADD COLUMN IF NOT EXISTS "acted_by_admin_id" text;--> statement-breakpoint
ALTER TABLE "grade_releases" ADD COLUMN IF NOT EXISTS "acted_by_admin_name" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deactivated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "deactivated_by" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "last_login_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_status_check";--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_status_check" CHECK ("users"."status" IN ('active', 'deactivated'));--> statement-breakpoint
ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_role_check";--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_role_check" CHECK ("users"."role" IN ('admin', 'dosen', 'mahasiswa'));--> statement-breakpoint
UPDATE "ai_providers" SET "scope" = 'global' WHERE "scope" IS DISTINCT FROM 'global';--> statement-breakpoint
INSERT INTO "ai_settings" ("id", "default_provider_id", "routing", "usage", "created_at", "updated_at")
SELECT 'default', "default_provider_id", "routing", "usage", "created_at", "updated_at"
FROM "ai_settings"
WHERE "id" <> 'default'
ORDER BY "updated_at" DESC, "created_at" ASC, "id" ASC
LIMIT 1
ON CONFLICT ("id") DO NOTHING;