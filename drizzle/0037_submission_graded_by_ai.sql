ALTER TABLE "submissions" ADD COLUMN IF NOT EXISTS "graded_by_ai" boolean DEFAULT false NOT NULL;
