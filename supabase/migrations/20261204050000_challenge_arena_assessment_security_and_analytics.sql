-- Challenge Arena: availability controls, calculator setting, persistent timer/participant info,
-- answer-key protection, server-side grading, and creator analytics RPCs.

-- 1. Extend public.quizzes with availability & assessment configuration
ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS is_closed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS availability_mode text NOT NULL DEFAULT 'always',
  ADD COLUMN IF NOT EXISTS available_from timestamptz,
  ADD COLUMN IF NOT EXISTS available_until timestamptz,
  ADD COLUMN IF NOT EXISTS availability_duration_minutes integer,
  ADD COLUMN IF NOT EXISTS activated_at timestamptz,
  ADD COLUMN IF NOT EXISTS allow_calculator boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS require_participant_class boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'quizzes_availability_mode_check'
  ) THEN
    ALTER TABLE public.quizzes
      ADD CONSTRAINT quizzes_availability_mode_check
      CHECK (availability_mode IN ('always', 'scheduled', 'duration'));
  END IF;
END $$;

-- 2. Extend public.quiz_attempts with participant identity, timing, and status
ALTER TABLE public.quiz_attempts ALTER COLUMN user_id DROP NOT NULL;

ALTER TABLE public.quiz_attempts
  ADD COLUMN IF NOT EXISTS participant_name text,
  ADD COLUMN IF NOT EXISTS participant_class text,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'completed',
  ADD COLUMN IF NOT EXISTS started_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz,
  ADD COLUMN IF NOT EXISTS max_score integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS percentage numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS incorrect_answers integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unanswered_questions integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attempt_token uuid NOT NULL DEFAULT gen_random_uuid();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'quiz_attempts_status_check'
  ) THEN
    ALTER TABLE public.quiz_attempts
      ADD CONSTRAINT quiz_attempts_status_check
      CHECK (status IN ('in_progress', 'completed', 'expired'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_quiz_id_created
  ON public.quiz_attempts (quiz_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_token
  ON public.quiz_attempts (id, attempt_token);

-- 3. Harden RLS policies without dropping existing policies:
ALTER POLICY "Anyone can view questions of accessible quizzes" ON public.quiz_questions
  USING (
    EXISTS (
      SELECT 1 FROM public.quizzes q
      WHERE q.id = quiz_questions.quiz_id AND q.creator_id = auth.uid()
    )
    OR public.has_role(auth.uid(), 'admin'::app_role)
  );

ALTER POLICY "Users can view their own attempts" ON public.quiz_attempts
  USING (
    auth.uid() = user_id
    OR EXISTS (
      SELECT 1 FROM public.quizzes q
      WHERE q.id = quiz_attempts.quiz_id AND q.creator_id = auth.uid()
    )
    OR public.has_role(auth.uid(), 'admin'::app_role)
  );
