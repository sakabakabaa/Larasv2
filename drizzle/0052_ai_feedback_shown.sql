-- The lecturer explicitly approved the AI part of this feedback for the student.
ALTER TABLE "submissions" ADD COLUMN "ai_feedback_shown" boolean DEFAULT false NOT NULL;
