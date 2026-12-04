CREATE OR REPLACE FUNCTION public.get_quiz_creator_analytics(p_quiz_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_quiz public.quizzes%ROWTYPE;
  v_uid uuid := auth.uid();
  v_attempts jsonb := '[]'::jsonb;
  v_summary jsonb;
  v_question_stats jsonb := '[]'::jsonb;
  v_q RECORD;
  v_q_idx integer := 0;
  v_opt_count integer;
  v_opt_arr jsonb;
  v_opt_idx integer;
  v_sel_count integer;
  v_correct_cnt integer;
  v_incorrect_cnt integer;
  v_skipped_cnt integer;
  v_answered_cnt integer;
BEGIN
  SELECT * INTO v_quiz FROM public.quizzes WHERE id = p_quiz_id LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Quiz not found.';
  END IF;

  IF v_uid IS NULL OR (v_quiz.creator_id <> v_uid AND NOT public.has_role(v_uid, 'admin'::app_role)) THEN
    RAISE EXCEPTION 'Access denied: only the quiz creator can view analytics.';
  END IF;

  WITH numbered AS (
    SELECT
      qa.*,
      COALESCE(
        NULLIF(TRIM(qa.participant_name), ''),
        NULLIF(TRIM(p.name), ''),
        NULLIF(TRIM(u.email), ''),
        'Anonymous Participant'
      ) AS resolved_name,
      ROW_NUMBER() OVER (
        PARTITION BY LOWER(COALESCE(qa.user_id::text, NULLIF(TRIM(qa.participant_name), ''), qa.id::text))
        ORDER BY qa.started_at ASC, qa.created_at ASC
      ) AS attempt_number
    FROM public.quiz_attempts qa
    LEFT JOIN public.profiles p ON p.id = qa.user_id
    LEFT JOIN auth.users u ON u.id = qa.user_id
    WHERE qa.quiz_id = p_quiz_id
  )
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', n.id,
        'user_id', n.user_id,
        'participant_name', n.resolved_name,
        'participant_class', n.participant_class,
        'attempt_number', n.attempt_number,
        'status', n.status,
        'score', n.score,
        'max_score', COALESCE(NULLIF(n.max_score, 0), n.total_points, 0),
        'total_points', n.total_points,
        'percentage', CASE
          WHEN COALESCE(NULLIF(n.max_score, 0), n.total_points, 0) > 0
            THEN ROUND((n.score::numeric / COALESCE(NULLIF(n.max_score, 0), n.total_points)::numeric) * 100, 2)
          ELSE n.percentage
        END,
        'correct_answers', n.correct_answers,
        'incorrect_answers', COALESCE(NULLIF(n.incorrect_answers, 0), GREATEST(0, n.total_questions - n.correct_answers)),
        'unanswered_questions', n.unanswered_questions,
        'total_questions', n.total_questions,
        'time_taken', n.time_taken,
        'started_at', n.started_at,
        'expires_at', n.expires_at,
        'submitted_at', COALESCE(n.submitted_at, n.completed_at),
        'completed_at', n.completed_at,
        'answers', COALESCE(to_jsonb(n.user_answers), n.answers, '[]'::jsonb)
      )
      ORDER BY COALESCE(n.submitted_at, n.completed_at, n.started_at, n.created_at) DESC
    ),
    '[]'::jsonb
  )
  INTO v_attempts
  FROM numbered n;

  WITH completed AS (
    SELECT
      qa.*,
      CASE
        WHEN COALESCE(NULLIF(qa.max_score, 0), qa.total_points, 0) > 0
          THEN (qa.score::numeric / COALESCE(NULLIF(qa.max_score, 0), qa.total_points)::numeric) * 100
        ELSE qa.percentage::numeric
      END AS computed_pct
    FROM public.quiz_attempts qa
    WHERE qa.quiz_id = p_quiz_id AND qa.status = 'completed'
  )
  SELECT jsonb_build_object(
    'total_attempts', (SELECT COUNT(*) FROM public.quiz_attempts WHERE quiz_id = p_quiz_id),
    'completed_attempts', (SELECT COUNT(*) FROM completed),
    'in_progress_attempts', (SELECT COUNT(*) FROM public.quiz_attempts WHERE quiz_id = p_quiz_id AND status = 'in_progress'),
    'unique_participants', (
      SELECT COUNT(DISTINCT LOWER(COALESCE(user_id::text, NULLIF(TRIM(participant_name), ''), id::text)))
      FROM public.quiz_attempts
      WHERE quiz_id = p_quiz_id
    ),
    'average_score', COALESCE((SELECT ROUND(AVG(score), 2) FROM completed), 0),
    'average_percentage', COALESCE((SELECT ROUND(AVG(computed_pct), 2) FROM completed), 0),
    'highest_score', COALESCE((SELECT MAX(score) FROM completed), 0),
    'lowest_score', COALESCE((SELECT MIN(score) FROM completed), 0),
    'average_time_seconds', COALESCE((SELECT ROUND(AVG(time_taken))::integer FROM completed WHERE time_taken IS NOT NULL), 0),
    'pass_rate', COALESCE(
      (SELECT ROUND((COUNT(*) FILTER (WHERE computed_pct >= 50)::numeric / NULLIF(COUNT(*), 0)) * 100, 2) FROM completed),
      0
    )
  ) INTO v_summary;

  FOR v_q IN
    SELECT * FROM public.quiz_questions
    WHERE quiz_id = p_quiz_id
    ORDER BY order_index ASC, created_at ASC
  LOOP
    v_q_idx := v_q_idx + 1;
    v_opt_count := COALESCE(jsonb_array_length(v_q.options), 4);

    SELECT
      COUNT(*) FILTER (WHERE sel = v_q.correct_answer),
      COUNT(*) FILTER (WHERE sel IS NOT NULL AND sel <> v_q.correct_answer),
      COUNT(*) FILTER (WHERE sel IS NULL),
      COUNT(*) FILTER (WHERE sel IS NOT NULL)
    INTO v_correct_cnt, v_incorrect_cnt, v_skipped_cnt, v_answered_cnt
    FROM (
      SELECT
        CASE
          WHEN qa.user_answers IS NOT NULL AND array_length(qa.user_answers, 1) >= v_q_idx
            THEN qa.user_answers[v_q_idx]
          WHEN qa.answers IS NOT NULL AND jsonb_typeof(qa.answers) = 'array' AND jsonb_array_length(qa.answers) >= v_q_idx
            AND jsonb_typeof(qa.answers->(v_q_idx - 1)) = 'number'
            THEN (qa.answers->>(v_q_idx - 1))::integer
          ELSE NULL
        END AS sel
      FROM public.quiz_attempts qa
      WHERE qa.quiz_id = p_quiz_id AND qa.status = 'completed'
    ) sub;

    v_opt_arr := '[]'::jsonb;
    FOR v_opt_idx IN 0..(GREATEST(0, v_opt_count - 1))
    LOOP
      SELECT COUNT(*) INTO v_sel_count
      FROM (
        SELECT
          CASE
            WHEN qa.user_answers IS NOT NULL AND array_length(qa.user_answers, 1) >= v_q_idx
              THEN qa.user_answers[v_q_idx]
            WHEN qa.answers IS NOT NULL AND jsonb_typeof(qa.answers) = 'array' AND jsonb_array_length(qa.answers) >= v_q_idx
              AND jsonb_typeof(qa.answers->(v_q_idx - 1)) = 'number'
              THEN (qa.answers->>(v_q_idx - 1))::integer
            ELSE NULL
          END AS sel
        FROM public.quiz_attempts qa
        WHERE qa.quiz_id = p_quiz_id AND qa.status = 'completed'
      ) sub2
      WHERE sub2.sel = v_opt_idx;

      v_opt_arr := v_opt_arr || to_jsonb(v_sel_count);
    END LOOP;

    v_question_stats := v_question_stats || jsonb_build_array(
      jsonb_build_object(
        'question_id', v_q.id,
        'order_index', v_q_idx - 1,
        'question', v_q.question,
        'options', v_q.options,
        'correct_answer', v_q.correct_answer,
        'explanation', v_q.explanation,
        'points', COALESCE(v_q.points, 10),
        'answered_count', COALESCE(v_answered_cnt, 0),
        'correct_count', COALESCE(v_correct_cnt, 0),
        'incorrect_count', COALESCE(v_incorrect_cnt, 0),
        'skipped_count', COALESCE(v_skipped_cnt, 0),
        'accuracy_pct', COALESCE(
          ROUND((v_correct_cnt::numeric / NULLIF(v_correct_cnt + v_incorrect_cnt + v_skipped_cnt, 0)) * 100, 1),
          0
        ),
        'option_counts', v_opt_arr
      )
    );
  END LOOP;

  RETURN jsonb_build_object(
    'quiz', to_jsonb(v_quiz),
    'availability', public.evaluate_quiz_availability(v_quiz),
    'summary', v_summary,
    'attempts', v_attempts,
    'question_analysis', v_question_stats
  );
END;
$$;
