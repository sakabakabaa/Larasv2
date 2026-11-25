CREATE TABLE "guest_support_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"thread_id" text NOT NULL,
	"sender_id" text,
	"sender_name" text NOT NULL,
	"sender_role" text NOT NULL,
	"body" text NOT NULL,
	"created_at_label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_support_messages_sender_role_check" CHECK ("guest_support_messages"."sender_role" IN ('guest', 'lecturer'))
);
--> statement-breakpoint
CREATE TABLE "guest_support_reads" (
	"id" text PRIMARY KEY NOT NULL,
	"thread_id" text NOT NULL,
	"lecturer_id" text NOT NULL,
	"last_read_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guest_support_threads" (
	"id" text PRIMARY KEY NOT NULL,
	"ref" text NOT NULL,
	"token_hash" text NOT NULL,
	"nim_hash" text NOT NULL,
	"student_id" text,
	"status" text DEFAULT 'open' NOT NULL,
	"verified_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "guest_support_threads_ref_unique" UNIQUE("ref"),
	CONSTRAINT "guest_support_threads_status_check" CHECK ("guest_support_threads"."status" IN ('open', 'held', 'resolved'))
);
--> statement-breakpoint
CREATE TABLE "support_events" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"nim_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "support_events_kind_check" CHECK ("support_events"."kind" IN ('chat_unknown_nim'))
);
--> statement-breakpoint
ALTER TABLE "guest_support_messages" ADD CONSTRAINT "guest_support_messages_thread_id_guest_support_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."guest_support_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_support_reads" ADD CONSTRAINT "guest_support_reads_thread_id_guest_support_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."guest_support_threads"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_support_reads" ADD CONSTRAINT "guest_support_reads_lecturer_id_users_id_fk" FOREIGN KEY ("lecturer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_support_threads" ADD CONSTRAINT "guest_support_threads_student_id_users_id_fk" FOREIGN KEY ("student_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "guest_support_messages_thread_id_idx" ON "guest_support_messages" USING btree ("thread_id");--> statement-breakpoint
CREATE UNIQUE INDEX "guest_support_reads_thread_lecturer_uq" ON "guest_support_reads" USING btree ("thread_id","lecturer_id");--> statement-breakpoint
CREATE INDEX "guest_support_threads_student_id_idx" ON "guest_support_threads" USING btree ("student_id");--> statement-breakpoint
CREATE INDEX "guest_support_threads_nim_hash_idx" ON "guest_support_threads" USING btree ("nim_hash");