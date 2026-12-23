-- What an AI helper action changed, kept for one hour so the lecturer can take it back.
CREATE TABLE "ai_undos" (
	"id" text PRIMARY KEY NOT NULL,
	"course_id" text NOT NULL,
	"actor_id" text NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"data" jsonb NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_undos" ADD CONSTRAINT "ai_undos_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_undos" ADD CONSTRAINT "ai_undos_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_undos_course_id_idx" ON "ai_undos" USING btree ("course_id");--> statement-breakpoint
CREATE INDEX "ai_undos_actor_id_idx" ON "ai_undos" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "ai_undos_expires_at_idx" ON "ai_undos" USING btree ("expires_at");
