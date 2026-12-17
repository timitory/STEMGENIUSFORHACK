-- Migration: Fix Dashboard Progress, Subject Categorization, Streaks & Global Leaderboard Ranks
-- Covers completed quiz_attempts (INSERT + UPDATE), past_question_sessions, and clinical_exam_attempts

CREATE OR REPLACE FUNCTION public.classify_stem_bucket(p_subject text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $$
DECLARE
  v_sub text := lower(trim(coalesce(p_subject, '')));
BEGIN
  IF v_sub = '' THEN
    RETURN 'science';
  END IF;

  IF v_sub ~ '(math|algebra|calculus|geometry|trigonometry|statistics|probability|arithmetic|further math)' THEN
    RETURN 'math';
  END IF;

  IF v_sub ~ '(engineer|circuit|mechanic|thermodynamic|statics|dynamics|civil|electrical|structural|robotics|materials)' THEN
    RETURN 'engineering';
  END IF;

  IF v_sub ~ '(tech|computer|coding|program|software|algorithm|data|machine learning|cyber|network|web|ict|document-based|general)' THEN
    RETURN 'technology';
  END IF;

  -- Biology, Chemistry, Physics, Anatomy, Physiology, Biochemistry, Microbiology, Pharmacology, Pathology, Medicine, Surgery, Agriculture, etc.
  RETURN 'science';
END;
$$;

CREATE OR REPLACE FUNCTION public.update_user_ranks()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_total_students integer;
BEGIN
  SELECT COUNT(*)::int
  INTO v_total_students
  FROM public.leaderboard_scores;

  WITH ranked AS (
    SELECT
      user_id,
      ROW_NUMBER() OVER (
        ORDER BY total_score DESC, total_correct DESC, total_quizzes DESC, updated_at ASC
      )::int AS new_rank
    FROM public.leaderboard_scores
  )
  UPDATE public.profiles p
  SET
    rank = COALESCE(r.new_rank, 0),
    total_students = GREATEST(v_total_students, COALESCE(p.total_students, 0))
  FROM ranked r
  WHERE p.id = r.user_id;

  UPDATE public.profiles p
  SET
    rank = 0,
    total_students = GREATEST(v_total_students, COALESCE(p.total_students, 0))
  WHERE NOT EXISTS (
    SELECT 1 FROM public.leaderboard_scores l WHERE l.user_id = p.id
  )
  AND (COALESCE(p.rank, 0) <> 0 OR COALESCE(p.total_students, 0) <> v_total_students);
END;
$$;

CREATE OR REPLACE FUNCTION public.recompute_user_leaderboard_and_progress(p_user_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_total_score integer := 0;
  v_total_quizzes integer := 0;
  v_total_correct integer := 0;
  v_total_questions integer := 0;
  v_math_score integer := 0;
  v_science_score integer := 0;
  v_tech_score integer := 0;
  v_eng_score integer := 0;
  v_math_units integer := 0;
  v_science_units integer := 0;
  v_tech_units integer := 0;
  v_eng_units integer := 0;
  v_curr_streak integer := 0;
  v_best_streak integer := 0;
  v_latest_day date := NULL;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  WITH unified AS (
    SELECT
      public.classify_stem_bucket(subject) AS bucket,
      GREATEST(0, COALESCE(score, 0))::int AS pts,
      GREATEST(0, COALESCE(correct_answers, 0))::int AS correct_cnt,
      GREATEST(1, COALESCE(total_questions, 1))::int AS total_cnt,
      COALESCE(completed_at, created_at, now())::date AS activity_day
    FROM public.quiz_attempts
    WHERE user_id = p_user_id
      AND COALESCE(status, 'completed') = 'completed'

    UNION ALL

    SELECT
      public.classify_stem_bucket(subject) AS bucket,
      GREATEST(COALESCE(score, 0), COALESCE(correct_answers, 0) * 10)::int AS pts,
      GREATEST(0, COALESCE(correct_answers, 0))::int AS correct_cnt,
      GREATEST(1, COALESCE(total_questions, 1))::int AS total_cnt,
      COALESCE(completed_at, updated_at, created_at, now())::date AS activity_day
    FROM public.past_question_sessions
    WHERE user_id = p_user_id
      AND status = 'completed'

    UNION ALL

    SELECT
      public.classify_stem_bucket(subject) AS bucket,
      GREATEST(
        ROUND(COALESCE(total_score, 0))::int,
        ROUND(COALESCE(percentage, 0))::int
      )::int AS pts,
      GREATEST(
        0,
        COALESCE(correct_count, CASE WHEN COALESCE(percentage, 0) >= 50 THEN 1 ELSE 0 END)
      )::int AS correct_cnt,
      GREATEST(
        1,
        COALESCE(correct_count, 0) + COALESCE(incorrect_count, 0) + COALESCE(unanswered_count, 0)
      )::int AS total_cnt,
      COALESCE(submitted_at, updated_at, created_at, now())::date AS activity_day
    FROM public.clinical_exam_attempts
    WHERE user_id = p_user_id
      AND status IN ('completed', 'graded')
  ),
  agg AS (
    SELECT
      COUNT(*)::int AS cnt,
      COALESCE(SUM(pts), 0)::int AS sum_pts,
      COALESCE(SUM(correct_cnt), 0)::int AS sum_correct,
      COALESCE(SUM(total_cnt), 0)::int AS sum_total,
      COALESCE(SUM(CASE WHEN bucket = 'math' THEN pts ELSE 0 END), 0)::int AS s_math,
      COALESCE(SUM(CASE WHEN bucket = 'science' THEN pts ELSE 0 END), 0)::int AS s_science,
      COALESCE(SUM(CASE WHEN bucket = 'technology' THEN pts ELSE 0 END), 0)::int AS s_tech,
      COALESCE(SUM(CASE WHEN bucket = 'engineering' THEN pts ELSE 0 END), 0)::int AS s_eng,
      COALESCE(SUM(CASE WHEN bucket = 'math' THEN (correct_cnt * 4 + 5) ELSE 0 END), 0)::int AS u_math,
      COALESCE(SUM(CASE WHEN bucket = 'science' THEN (correct_cnt * 4 + 5) ELSE 0 END), 0)::int AS u_science,
      COALESCE(SUM(CASE WHEN bucket = 'technology' THEN (correct_cnt * 4 + 5) ELSE 0 END), 0)::int AS u_tech,
      COALESCE(SUM(CASE WHEN bucket = 'engineering' THEN (correct_cnt * 4 + 5) ELSE 0 END), 0)::int AS u_eng,
      MAX(activity_day) AS max_day
    FROM unified
  ),
  days AS (
    SELECT DISTINCT activity_day AS d
    FROM unified
    WHERE activity_day IS NOT NULL
  ),
  streaks AS (
    SELECT
      d,
      d - (ROW_NUMBER() OVER (ORDER BY d))::int AS grp
    FROM days
  ),
  streak_runs AS (
    SELECT
      COUNT(*)::int AS len,
      MAX(d) AS run_end
    FROM streaks
    GROUP BY grp
  )
  SELECT
    agg.cnt, agg.sum_pts, agg.sum_correct, agg.sum_total,
    agg.s_math, agg.s_science, agg.s_tech, agg.s_eng,
    agg.u_math, agg.u_science, agg.u_tech, agg.u_eng,
    agg.max_day,
    COALESCE((SELECT MAX(len) FROM streak_runs), 0),
    COALESCE((
      SELECT len FROM streak_runs
      WHERE run_end >= (CURRENT_DATE - 1)
      ORDER BY run_end DESC
      LIMIT 1
    ), 0)
  INTO
    v_total_quizzes, v_total_score, v_total_correct, v_total_questions,
    v_math_score, v_science_score, v_tech_score, v_eng_score,
    v_math_units, v_science_units, v_tech_units, v_eng_units,
    v_latest_day, v_best_streak, v_curr_streak
  FROM agg;

  IF v_total_quizzes > 0 OR EXISTS (SELECT 1 FROM public.leaderboard_scores WHERE user_id = p_user_id) THEN
    INSERT INTO public.leaderboard_scores (
      user_id, total_score, total_quizzes, total_correct, total_questions_attempted,
      math_score, science_score, technology_score, engineering_score,
      current_streak, best_streak, updated_at
    )
    VALUES (
      p_user_id, v_total_score, v_total_quizzes, v_total_correct, v_total_questions,
      v_math_score, v_science_score, v_tech_score, v_eng_score,
      v_curr_streak, v_best_streak, now()
    )
    ON CONFLICT (user_id)
    DO UPDATE SET
      total_score = EXCLUDED.total_score,
      total_quizzes = EXCLUDED.total_quizzes,
      total_correct = EXCLUDED.total_correct,
      total_questions_attempted = EXCLUDED.total_questions_attempted,
      math_score = EXCLUDED.math_score,
      science_score = EXCLUDED.science_score,
      technology_score = EXCLUDED.technology_score,
      engineering_score = EXCLUDED.engineering_score,
      current_streak = EXCLUDED.current_streak,
      best_streak = GREATEST(leaderboard_scores.best_streak, EXCLUDED.best_streak),
      updated_at = now();
  END IF;

  UPDATE public.profiles
  SET
    progress = jsonb_build_object(
      'math', LEAST(100, GREATEST(0, v_math_units)),
      'science', LEAST(100, GREATEST(0, v_science_units)),
      'technology', LEAST(100, GREATEST(0, v_tech_units)),
      'engineering', LEAST(100, GREATEST(0, v_eng_units))
    ),
    updated_at = now()
  WHERE id = p_user_id;
END;
$$;

-- Trigger wrapper so quiz_attempts (INSERT or UPDATE -> completed),
-- past_question_sessions (INSERT/UPDATE -> completed),
-- and clinical_exam_attempts (INSERT/UPDATE -> completed/graded) all sync live.
CREATE OR REPLACE FUNCTION public.update_leaderboard_score()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_user_id uuid;
  v_new_done boolean := false;
  v_old_done boolean := false;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_user_id := OLD.user_id;
  ELSE
    v_user_id := NEW.user_id;
  END IF;

  IF v_user_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  IF TG_TABLE_NAME = 'clinical_exam_attempts' THEN
    v_new_done := (TG_OP <> 'DELETE') AND (NEW.status IN ('completed', 'graded'));
    v_old_done := (TG_OP <> 'INSERT') AND (OLD.status IN ('completed', 'graded'));
  ELSE
    v_new_done := (TG_OP <> 'DELETE') AND (COALESCE(NEW.status, 'completed') = 'completed');
    v_old_done := (TG_OP <> 'INSERT') AND (COALESCE(OLD.status, 'completed') = 'completed');
  END IF;

  -- Skip no-op updates while still in progress
  IF TG_OP = 'UPDATE' AND NOT v_new_done AND NOT v_old_done THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' AND NOT v_new_done THEN
    RETURN NEW;
  END IF;

  PERFORM public.recompute_user_leaderboard_and_progress(v_user_id);
  PERFORM public.update_user_ranks();

  RETURN COALESCE(NEW, OLD);
END;
$$;

-- 1. quiz_attempts trigger (INSERT + UPDATE)
DROP TRIGGER IF EXISTS on_quiz_attempt_created ON public.quiz_attempts;
CREATE TRIGGER on_quiz_attempt_created
AFTER INSERT OR UPDATE ON public.quiz_attempts
FOR EACH ROW
EXECUTE FUNCTION public.update_leaderboard_score();

-- 2. past_question_sessions trigger
DROP TRIGGER IF EXISTS on_past_question_session_completed ON public.past_question_sessions;
CREATE TRIGGER on_past_question_session_completed
AFTER INSERT OR UPDATE ON public.past_question_sessions
FOR EACH ROW
EXECUTE FUNCTION public.update_leaderboard_score();

-- 3. clinical_exam_attempts trigger
DROP TRIGGER IF EXISTS on_clinical_exam_attempt_completed ON public.clinical_exam_attempts;
CREATE TRIGGER on_clinical_exam_attempt_completed
AFTER INSERT OR UPDATE ON public.clinical_exam_attempts
FOR EACH ROW
EXECUTE FUNCTION public.update_leaderboard_score();

-- Backfill all existing active users and recompute global ranks
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN (
    SELECT DISTINCT user_id FROM public.quiz_attempts WHERE user_id IS NOT NULL
    UNION
    SELECT DISTINCT user_id FROM public.past_question_sessions WHERE user_id IS NOT NULL
    UNION
    SELECT DISTINCT user_id FROM public.clinical_exam_attempts WHERE user_id IS NOT NULL
    UNION
    SELECT DISTINCT user_id FROM public.leaderboard_scores WHERE user_id IS NOT NULL
  ) LOOP
    PERFORM public.recompute_user_leaderboard_and_progress(r.user_id);
  END LOOP;

  PERFORM public.update_user_ranks();
END;
$$;
