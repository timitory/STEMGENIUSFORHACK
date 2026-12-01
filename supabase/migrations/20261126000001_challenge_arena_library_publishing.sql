-- Migration: challenge_arena_library_publishing
-- Adds library publishing metadata columns to the quizzes table so that
-- a Challenge Arena quiz can optionally be published to the Past Questions Library.
-- All changes are additive and idempotent (IF NOT EXISTS / ALTER … ADD COLUMN IF NOT EXISTS).

-- ───────────────────────────────────────────────────────────────────────────────
-- 1. Extend the `quizzes` table with library-publishing columns
-- ───────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS publish_to_library          BOOLEAN  DEFAULT false,
  ADD COLUMN IF NOT EXISTS library_submission_id       UUID     REFERENCES public.user_submitted_collections(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS library_institution         TEXT,
  ADD COLUMN IF NOT EXISTS library_faculty             TEXT,
  ADD COLUMN IF NOT EXISTS library_programme           TEXT,
  ADD COLUMN IF NOT EXISTS library_academic_level      TEXT,
  ADD COLUMN IF NOT EXISTS library_exam_period         TEXT,
  ADD COLUMN IF NOT EXISTS library_academic_session    TEXT,
  ADD COLUMN IF NOT EXISTS library_course_code         TEXT,
  ADD COLUMN IF NOT EXISTS library_course_title        TEXT,
  ADD COLUMN IF NOT EXISTS library_compiler_name       TEXT,
  ADD COLUMN IF NOT EXISTS library_description         TEXT,
  ADD COLUMN IF NOT EXISTS library_cover_image_url     TEXT,
  ADD COLUMN IF NOT EXISTS library_category            TEXT     DEFAULT 'university',
  ADD COLUMN IF NOT EXISTS library_submission_category TEXT;

-- ───────────────────────────────────────────────────────────────────────────────
-- 2. Helpful index for looking up quizzes by their linked library submission
-- ───────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_quizzes_library_submission_id
  ON public.quizzes (library_submission_id)
  WHERE library_submission_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_quizzes_publish_to_library
  ON public.quizzes (publish_to_library)
  WHERE publish_to_library = true;

-- ───────────────────────────────────────────────────────────────────────────────
-- Comments for documentation
-- ───────────────────────────────────────────────────────────────────────────────

COMMENT ON COLUMN public.quizzes.publish_to_library
  IS 'When true, this quiz will also appear in the Past Questions Library.';

COMMENT ON COLUMN public.quizzes.library_submission_id
  IS 'FK to user_submitted_collections – set when the quiz was converted into a library submission.';

COMMENT ON COLUMN public.quizzes.library_category
  IS 'Library category: ''university'', ''national'', or ''general''.';

COMMENT ON COLUMN public.quizzes.library_submission_category
  IS 'Submission category used in the library flow: ''national'' or ''university''.';

-- ───────────────────────────────────────────────────────────────────────────────
-- 3. Extend `user_submitted_collections` and `past_question_collections`
--    with `source_quiz_id` and `library_category` so Challenge Arena quizzes
--    can be linked without duplicating question content until approved.
-- ───────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.user_submitted_collections
  ADD COLUMN IF NOT EXISTS source_quiz_id   UUID REFERENCES public.quizzes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS library_category TEXT DEFAULT 'university';

-- Allow document_url to be NULL when a submission originates from a Challenge Arena quiz
ALTER TABLE public.user_submitted_collections
  ALTER COLUMN document_url DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_submitted_collections_source_quiz_id
  ON public.user_submitted_collections (source_quiz_id)
  WHERE source_quiz_id IS NOT NULL;

ALTER TABLE public.past_question_collections
  ADD COLUMN IF NOT EXISTS source_quiz_id   UUID REFERENCES public.quizzes(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS library_category TEXT DEFAULT 'university';

CREATE UNIQUE INDEX IF NOT EXISTS idx_past_question_collections_source_quiz_id
  ON public.past_question_collections (source_quiz_id)
  WHERE source_quiz_id IS NOT NULL;

COMMENT ON COLUMN public.user_submitted_collections.source_quiz_id
  IS 'Optional FK to quizzes(id) when the library submission was created from Challenge Arena.';

COMMENT ON COLUMN public.past_question_collections.source_quiz_id
  IS 'Optional FK to quizzes(id) when the published collection originated from Challenge Arena.';
