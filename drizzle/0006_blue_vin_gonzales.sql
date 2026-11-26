DROP INDEX "idempotency_actor_request_uq";--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD COLUMN "request_hash" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "live_sessions" ADD COLUMN "ends_at" timestamp with time zone;--> statement-breakpoint
-- Existing sessions keep a generous window derived from the persisted join deadline.
-- Legacy local date/time strings are deliberately not parsed during migration.
UPDATE "live_sessions" SET "ends_at" = "join_until" + interval '60 minutes' WHERE "ends_at" IS NULL;--> statement-breakpoint
ALTER TABLE "live_sessions" ALTER COLUMN "ends_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "live_sessions" ALTER COLUMN "ends_at" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "idempotency_actor_request_method_path_uq" ON "idempotency_keys" USING btree ("actor_scope","request_id","method","path");
