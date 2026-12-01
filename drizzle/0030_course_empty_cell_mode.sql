ALTER TABLE "courses" ADD COLUMN IF NOT EXISTS "empty_cell_mode" text DEFAULT 'skip' NOT NULL CHECK ("empty_cell_mode" IN ('skip', 'zero'));
