-- Kahoot-Style Synchronized Multiplayer Live Quiz Strategy (modeled on Clinical Arena)

-- 1. Extend live_quizzes with full synchronized phase, countdown, scoring & audio config
ALTER TABLE public.live_quizzes
  ADD COLUMN IF NOT EXISTS subject text DEFAULT 'General STEM',
  ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS is_locked boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS phase text NOT NULL DEFAULT 'lobby',
  ADD COLUMN IF NOT EXISTS countdown_seconds integer NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS transition_seconds integer NOT NULL DEFAULT 4,
  ADD COLUMN IF NOT EXISTS countdown_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS transition_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS question_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS question_ends_at timestamptz,
  ADD COLUMN IF NOT EXISTS pause_remaining_seconds integer,
  ADD COLUMN IF NOT EXISTS progression_mode text NOT NULL DEFAULT 'auto_timer',
  ADD COLUMN IF NOT EXISTS reveal_answers_mode text NOT NULL DEFAULT 'after_question',
  ADD COLUMN IF NOT EXISTS leaderboard_mode text NOT NULL DEFAULT 'after_question',
  ADD COLUMN IF NOT EXISTS chart_visibility_mode text NOT NULL DEFAULT 'after_answer',
  ADD COLUMN IF NOT EXISTS randomize_options boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS allow_late_join boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS allow_pausing boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS chart_revealed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS answer_revealed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS explanation_revealed boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS scoring_config jsonb NOT NULL DEFAULT '{"correct_points":1000,"speed_bonus_max":500,"streak_bonus":100,"wrong_penalty":0,"reject_late":true}'::jsonb,
  ADD COLUMN IF NOT EXISTS audio_settings jsonb NOT NULL DEFAULT '{"sfx_enabled":true,"disabled_sfx":{},"music_enabled":true,"music_track":"competitive_pulse","music_volume":0.35,"loop_music":true,"duck_during_speech":true,"play_in_lobby":true,"play_in_countdown":true,"play_in_exam":true,"play_in_leaderboard":true,"custom_sfx":{},"custom_music_url":null}'::jsonb;

-- 2. Extend live_quiz_questions for text, audio sounds, TTS prompts, optional images & multi-format answers
ALTER TABLE public.live_quiz_questions
  ADD COLUMN IF NOT EXISTS question_format text NOT NULL DEFAULT 'mcq',
  ADD COLUMN IF NOT EXISTS duration_seconds integer NOT NULL DEFAULT 30,
  ADD COLUMN IF NOT EXISTS explanation text,
  ADD COLUMN IF NOT EXISTS image_url text,
  ADD COLUMN IF NOT EXISTS audio_url text,
  ADD COLUMN IF NOT EXISTS tts_prompt text,
  ADD COLUMN IF NOT EXISTS accepted_answers jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS correct_indices jsonb NOT NULL DEFAULT '[]'::jsonb;

-- 3. Extend live_quiz_participants for Kahoot live score, streaks, response timing & heartbeat
ALTER TABLE public.live_quiz_participants
  ADD COLUMN IF NOT EXISTS score integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS correct_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS incorrect_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS streak integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_response_time_ms bigint NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS percentage numeric(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS connection_status text NOT NULL DEFAULT 'connected',
  ADD COLUMN IF NOT EXISTS last_seen_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS is_removed boolean NOT NULL DEFAULT false;

DELETE FROM public.live_quiz_participants a
USING public.live_quiz_participants b
WHERE a.ctid < b.ctid
  AND a.quiz_id = b.quiz_id
  AND a.user_id = b.user_id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_live_quiz_participants_unique_user
  ON public.live_quiz_participants(quiz_id, user_id);

-- 4. Extend live_quiz_answers with server grading metadata & dedup constraint
ALTER TABLE public.live_quiz_answers
  ADD COLUMN IF NOT EXISTS user_id uuid,
  ADD COLUMN IF NOT EXISTS question_index integer,
  ADD COLUMN IF NOT EXISTS response_text text,
  ADD COLUMN IF NOT EXISTS selected_indices jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS response_time_ms integer,
  ADD COLUMN IF NOT EXISTS base_points integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS speed_bonus integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS is_locked boolean NOT NULL DEFAULT true;

DELETE FROM public.live_quiz_answers a
USING public.live_quiz_answers b
WHERE a.ctid < b.ctid
  AND a.quiz_id = b.quiz_id
  AND a.participant_id = b.participant_id
  AND a.question_id = b.question_id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_live_quiz_answers_unique
  ON public.live_quiz_answers(quiz_id, participant_id, question_id);

-- Ensure live_quiz_scores supports unique per-quiz participant upsert
DELETE FROM public.live_quiz_scores a
USING public.live_quiz_scores b
WHERE a.ctid < b.ctid
  AND a.quiz_id = b.quiz_id
  AND a.participant_id = b.participant_id;

CREATE UNIQUE INDEX IF NOT EXISTS idx_live_quiz_scores_unique_part
  ON public.live_quiz_scores(quiz_id, participant_id);

-- 5. Enable Realtime replication cleanly
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'live_quizzes'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_quizzes;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'live_quiz_participants'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_quiz_participants;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND tablename = 'live_quiz_answers'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.live_quiz_answers;
  END IF;
END $$;

-- 6. Public storage bucket for optional Live Quiz audio sounds & images
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'live-quiz-media',
  'live-quiz-media',
  true,
  20971520,
  ARRAY[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/mp4', 'audio/aac'
  ]
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Public read live quiz media" ON storage.objects;
CREATE POLICY "Public read live quiz media"
ON storage.objects FOR SELECT
USING (bucket_id = 'live-quiz-media');

DROP POLICY IF EXISTS "Authenticated users upload own live quiz media" ON storage.objects;
CREATE POLICY "Authenticated users upload own live quiz media"
ON storage.objects FOR INSERT
WITH CHECK (
  bucket_id = 'live-quiz-media'
  AND auth.uid() IS NOT NULL
  AND (storage.foldername(name))[1] = auth.uid()::text
);

DROP POLICY IF EXISTS "Owners delete own live quiz media" ON storage.objects;
CREATE POLICY "Owners delete own live quiz media"
ON storage.objects FOR DELETE
USING (
  bucket_id = 'live-quiz-media'
  AND auth.uid()::text = (storage.foldername(name))[1]
);

-- 7. Security helper
CREATE OR REPLACE FUNCTION public.is_live_quiz_host(_quiz_id uuid, _user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.live_quizzes
    WHERE id = _quiz_id AND creator_id = _user_id
  );
$$;

-- 8. RPC: Join or reconnect to Live Quiz room by PIN
CREATE OR REPLACE FUNCTION public.live_quiz_join_room(
  p_invite_code text,
  p_display_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz public.live_quizzes%ROWTYPE;
  v_part public.live_quiz_participants%ROWTYPE;
  v_name text;
  v_count integer;
  v_is_host boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;

  SELECT * INTO v_quiz
  FROM public.live_quizzes
  WHERE upper(invite_code) = upper(trim(p_invite_code))
  LIMIT 1;

  IF NOT FOUND THEN RAISE EXCEPTION 'Quiz PIN not found. Please check the code and try again.'; END IF;

  v_is_host := (v_quiz.creator_id = v_uid);

  SELECT * INTO v_part
  FROM public.live_quiz_participants
  WHERE quiz_id = v_quiz.id AND user_id = v_uid;

  IF FOUND THEN
    IF v_part.is_removed THEN
      RAISE EXCEPTION 'You were removed from this live quiz by the host.';
    END IF;
    UPDATE public.live_quiz_participants
    SET left_at = NULL,
        connection_status = 'connected',
        last_seen_at = NOW(),
        username = COALESCE(NULLIF(trim(p_display_name), ''), username)
    WHERE id = v_part.id
    RETURNING * INTO v_part;
  ELSE
    IF NOT v_is_host THEN
      IF v_quiz.is_locked THEN
        RAISE EXCEPTION 'This live quiz room is locked by the host.';
      END IF;
      IF v_quiz.phase = 'completed' OR v_quiz.status = 'completed' THEN
        RAISE EXCEPTION 'This live quiz has already ended.';
      END IF;
      IF v_quiz.phase IN ('countdown', 'question_active', 'reveal', 'transition', 'paused')
         AND NOT COALESCE(v_quiz.allow_late_join, true) THEN
        RAISE EXCEPTION 'Late join is disabled for this live quiz.';
      END IF;

      SELECT COUNT(*) INTO v_count
      FROM public.live_quiz_participants
      WHERE quiz_id = v_quiz.id AND NOT is_removed AND left_at IS NULL;

      IF v_count >= COALESCE(v_quiz.max_participants, 100) THEN
        RAISE EXCEPTION 'This live quiz room has reached full capacity.';
      END IF;
    END IF;

    SELECT COALESCE(NULLIF(trim(p_display_name), ''), name, 'Player')
    INTO v_name
    FROM public.profiles
    WHERE id = v_uid;

    INSERT INTO public.live_quiz_participants (
      quiz_id, user_id, username, is_ready, ready_at, connection_status, last_seen_at
    ) VALUES (
      v_quiz.id, v_uid, COALESCE(v_name, 'Player'),
      v_is_host, CASE WHEN v_is_host THEN NOW() ELSE NULL END,
      'connected', NOW()
    )
    RETURNING * INTO v_part;

    INSERT INTO public.live_quiz_scores (quiz_id, participant_id, question_index, total_points, correct_count)
    VALUES (v_quiz.id, v_part.id, 0, 0, 0)
    ON CONFLICT (quiz_id, participant_id) DO NOTHING;
  END IF;

  RETURN jsonb_build_object(
    'quiz', to_jsonb(v_quiz),
    'participant', to_jsonb(v_part),
    'is_host', v_is_host,
    'server_now', NOW()
  );
END;
$$;

-- 9. RPC: Get quiz questions (hiding answer keys until reveal or host)
CREATE OR REPLACE FUNCTION public.live_quiz_get_questions(p_quiz_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz public.live_quizzes%ROWTYPE;
  v_is_host boolean;
  v_reveal_key boolean;
  v_rows jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;

  SELECT * INTO v_quiz FROM public.live_quizzes WHERE id = p_quiz_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Quiz not found'; END IF;

  v_is_host := (v_quiz.creator_id = v_uid);
  v_reveal_key := v_is_host
    OR (v_quiz.phase = 'reveal' AND v_quiz.answer_revealed)
    OR v_quiz.phase = 'completed'
    OR v_quiz.status = 'completed';

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', q.id,
      'quiz_id', q.quiz_id,
      'question_text', q.question_text,
      'question_format', q.question_format,
      'options', to_jsonb(q.options),
      'points', COALESCE(q.points, 1000),
      'order_index', q.order_index,
      'duration_seconds', COALESCE(q.duration_seconds, v_quiz.time_per_question, 30),
      'image_url', q.image_url,
      'audio_url', q.audio_url,
      'tts_prompt', q.tts_prompt,
      'correct_answer', CASE WHEN v_reveal_key THEN q.correct_answer ELSE NULL END,
      'correct_indices', CASE WHEN v_reveal_key THEN q.correct_indices ELSE NULL END,
      'accepted_answers', CASE WHEN v_reveal_key THEN q.accepted_answers ELSE NULL END,
      'explanation', CASE WHEN v_reveal_key AND (v_is_host OR v_quiz.explanation_revealed OR v_quiz.phase = 'completed') THEN q.explanation ELSE NULL END
    )
    ORDER BY q.order_index ASC
  ), '[]'::jsonb)
  INTO v_rows
  FROM public.live_quiz_questions q
  WHERE q.quiz_id = p_quiz_id;

  RETURN v_rows;
END;
$$;

-- 10. RPC: Host controls (mirroring arena_host_control)
CREATE OR REPLACE FUNCTION public.live_quiz_host_control(
  p_quiz_id uuid,
  p_action text,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz public.live_quizzes%ROWTYPE;
  v_q_idx integer;
  v_dur integer;
  v_total_qs integer;
  v_target_user uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF;

  SELECT * INTO v_quiz FROM public.live_quizzes WHERE id = p_quiz_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Live quiz not found'; END IF;

  IF v_quiz.creator_id <> v_uid THEN
    RAISE EXCEPTION 'Only the quiz host can perform this control action';
  END IF;

  SELECT COUNT(*) INTO v_total_qs FROM public.live_quiz_questions WHERE quiz_id = p_quiz_id;

  IF p_action = 'start_countdown' THEN
    IF v_total_qs = 0 THEN RAISE EXCEPTION 'Add at least 1 question before starting'; END IF;
    v_dur := GREATEST(3, COALESCE((p_payload->>'countdown_seconds')::int, v_quiz.countdown_seconds, 5));
    UPDATE public.live_quizzes
    SET status = 'playing',
        phase = 'countdown',
        started_at = COALESCE(started_at, NOW()),
        countdown_seconds = v_dur,
        countdown_ends_at = NOW() + make_interval(secs => v_dur),
        current_question_index = 0,
        questions_count = v_total_qs,
        chart_revealed = false,
        answer_revealed = false,
        explanation_revealed = false,
        updated_at = NOW()
    WHERE id = p_quiz_id
    RETURNING * INTO v_quiz;

  ELSIF p_action = 'activate_question' THEN
    v_q_idx := GREATEST(0, COALESCE((p_payload->>'question_index')::int, v_quiz.current_question_index, 0));
    IF v_q_idx >= v_total_qs THEN
      UPDATE public.live_quizzes
      SET status = 'completed',
          phase = 'completed',
          answer_revealed = true,
          chart_revealed = true,
          explanation_revealed = true,
          ended_at = NOW(),
          updated_at = NOW()
      WHERE id = p_quiz_id
      RETURNING * INTO v_quiz;
    ELSE
      SELECT GREATEST(5, COALESCE(duration_seconds, v_quiz.time_per_question, 30))
      INTO v_dur
      FROM public.live_quiz_questions
      WHERE quiz_id = p_quiz_id AND order_index = v_q_idx
      LIMIT 1;

      UPDATE public.live_quizzes
      SET status = 'playing',
          phase = 'question_active',
          current_question_index = v_q_idx,
          question_started_at = NOW(),
          question_ends_at = NOW() + make_interval(secs => COALESCE(v_dur, 30)),
          pause_remaining_seconds = NULL,
          chart_revealed = false,
          answer_revealed = false,
          explanation_revealed = false,
          updated_at = NOW()
      WHERE id = p_quiz_id
      RETURNING * INTO v_quiz;
    END IF;

  ELSIF p_action = 'reveal_stage' THEN
    UPDATE public.live_quizzes
    SET phase = 'reveal',
        chart_revealed = COALESCE((p_payload->>'chart_revealed')::boolean, true),
        answer_revealed = COALESCE((p_payload->>'answer_revealed')::boolean, v_quiz.reveal_answers_mode = 'after_question'),
        explanation_revealed = COALESCE((p_payload->>'explanation_revealed')::boolean, v_quiz.reveal_answers_mode = 'after_question'),
        updated_at = NOW()
    WHERE id = p_quiz_id
    RETURNING * INTO v_quiz;

  ELSIF p_action = 'start_transition' THEN
    v_dur := GREATEST(2, COALESCE((p_payload->>'transition_seconds')::int, v_quiz.transition_seconds, 4));
    UPDATE public.live_quizzes
    SET phase = 'transition',
        transition_ends_at = NOW() + make_interval(secs => v_dur),
        updated_at = NOW()
    WHERE id = p_quiz_id
    RETURNING * INTO v_quiz;

  ELSIF p_action = 'pause' THEN
    UPDATE public.live_quizzes
    SET phase = 'paused',
        pause_remaining_seconds = GREATEST(1, COALESCE(EXTRACT(EPOCH FROM (question_ends_at - NOW()))::int, 20)),
        updated_at = NOW()
    WHERE id = p_quiz_id
    RETURNING * INTO v_quiz;

  ELSIF p_action = 'resume' THEN
    v_dur := GREATEST(5, COALESCE(v_quiz.pause_remaining_seconds, 20));
    UPDATE public.live_quizzes
    SET phase = 'question_active',
        question_ends_at = NOW() + make_interval(secs => v_dur),
        pause_remaining_seconds = NULL,
        updated_at = NOW()
    WHERE id = p_quiz_id
    RETURNING * INTO v_quiz;

  ELSIF p_action = 'extend_timer' THEN
    v_dur := COALESCE((p_payload->>'seconds')::int, 15);
    UPDATE public.live_quizzes
    SET question_ends_at = COALESCE(question_ends_at, NOW()) + make_interval(secs => v_dur),
        pause_remaining_seconds = CASE WHEN pause_remaining_seconds IS NOT NULL THEN pause_remaining_seconds + v_dur ELSE NULL END,
        updated_at = NOW()
    WHERE id = p_quiz_id
    RETURNING * INTO v_quiz;

  ELSIF p_action = 'toggle_lock' THEN
    UPDATE public.live_quizzes
    SET is_locked = COALESCE((p_payload->>'locked')::boolean, NOT is_locked),
        updated_at = NOW()
    WHERE id = p_quiz_id
    RETURNING * INTO v_quiz;

  ELSIF p_action = 'kick_participant' THEN
    v_target_user := (p_payload->>'user_id')::uuid;
    UPDATE public.live_quiz_participants
    SET is_removed = true, connection_status = 'removed', left_at = NOW()
    WHERE quiz_id = p_quiz_id AND user_id = v_target_user;

  ELSIF p_action = 'complete' THEN
    UPDATE public.live_quizzes
    SET status = 'completed',
        phase = 'completed',
        answer_revealed = true,
        chart_revealed = true,
        explanation_revealed = true,
        ended_at = NOW(),
        updated_at = NOW()
    WHERE id = p_quiz_id
    RETURNING * INTO v_quiz;

  ELSE
    RAISE EXCEPTION 'Unsupported live quiz control action: %', p_action;
  END IF;

  RETURN to_jsonb(v_quiz);
END;
$$;

-- 11. RPC: Submit answer with speed bonus + streak grading
CREATE OR REPLACE FUNCTION public.live_quiz_submit_answer(
  p_quiz_id uuid,
  p_question_id uuid,
  p_question_index integer,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz public.live_quizzes%ROWTYPE;
  v_q public.live_quiz_questions%ROWTYPE;
  v_part public.live_quiz_participants%ROWTYPE;
  v_existing public.live_quiz_answers%ROWTYPE;
  v_is_correct boolean := false;
  v_base_pts integer := 0;
  v_speed_bonus integer := 0;
  v_streak_bonus integer := 0;
  v_total_pts integer := 0;
  v_elapsed_ms integer := 0;
  v_dur_ms integer := 30000;
  v_correct_points integer := 1000;
  v_speed_max integer := 500;
  v_streak_step integer := 100;
  v_sel_idx integer;
  v_user_text text;
  v_acc text;
  v_user_arr jsonb;
  v_exp_arr jsonb;
  v_score_sum integer;
  v_corr_cnt integer;
  v_inc_cnt integer;
  v_rt_sum bigint;
  v_total_qs integer;
  v_next_streak integer;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;

  SELECT * INTO v_quiz FROM public.live_quizzes WHERE id = p_quiz_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Live quiz not found'; END IF;
  IF v_quiz.phase <> 'question_active' THEN
    RAISE EXCEPTION 'Question is not currently accepting answers';
  END IF;

  SELECT * INTO v_part
  FROM public.live_quiz_participants
  WHERE quiz_id = p_quiz_id AND user_id = v_uid AND NOT is_removed;
  IF NOT FOUND THEN RAISE EXCEPTION 'You are not an active participant in this quiz'; END IF;

  IF COALESCE((v_quiz.scoring_config->>'reject_late')::boolean, true)
     AND v_quiz.question_ends_at IS NOT NULL
     AND NOW() > v_quiz.question_ends_at + interval '3 seconds' THEN
    RAISE EXCEPTION 'Time has expired for this question';
  END IF;

  SELECT * INTO v_existing
  FROM public.live_quiz_answers
  WHERE quiz_id = p_quiz_id AND participant_id = v_part.id AND question_id = p_question_id
  FOR UPDATE;
  IF FOUND AND v_existing.is_locked THEN
    RETURN to_jsonb(v_existing);
  END IF;

  SELECT * INTO v_q FROM public.live_quiz_questions WHERE id = p_question_id AND quiz_id = p_quiz_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Question not found'; END IF;

  SELECT COUNT(*) INTO v_total_qs FROM public.live_quiz_questions WHERE quiz_id = p_quiz_id;

  v_correct_points := COALESCE((v_quiz.scoring_config->>'correct_points')::int, v_q.points, 1000);
  v_speed_max := LEAST(COALESCE((v_quiz.scoring_config->>'speed_bonus_max')::int, 500), (v_correct_points * 0.5)::int);
  v_streak_step := COALESCE((v_quiz.scoring_config->>'streak_bonus')::int, 100);

  v_dur_ms := GREATEST(5000, COALESCE(v_q.duration_seconds, v_quiz.time_per_question, 30) * 1000);
  IF v_quiz.question_started_at IS NOT NULL THEN
    v_elapsed_ms := GREATEST(0, LEAST(v_dur_ms, (EXTRACT(EPOCH FROM (NOW() - v_quiz.question_started_at)) * 1000)::int));
  ELSE
    v_elapsed_ms := GREATEST(0, LEAST(v_dur_ms, COALESCE((p_payload->>'elapsed_ms')::int, 4000)));
  END IF;

  IF v_q.question_format = 'multiple_response' THEN
    SELECT COALESCE(jsonb_agg(val ORDER BY val), '[]'::jsonb) INTO v_user_arr
    FROM jsonb_array_elements_text(COALESCE(p_payload->'selectedIndices', '[]'::jsonb)) val;
    SELECT COALESCE(jsonb_agg(val ORDER BY val), '[]'::jsonb) INTO v_exp_arr
    FROM jsonb_array_elements_text(COALESCE(v_q.correct_indices, '[]'::jsonb)) val;
    v_is_correct := (v_user_arr = v_exp_arr AND jsonb_array_length(v_exp_arr) > 0);
  ELSIF v_q.question_format = 'short_answer' THEN
    v_user_text := lower(regexp_replace(trim(COALESCE(p_payload->>'text', '')), '\s+', ' ', 'g'));
    IF v_user_text <> '' THEN
      IF jsonb_array_length(COALESCE(v_q.accepted_answers, '[]'::jsonb)) > 0 THEN
        FOR v_acc IN SELECT jsonb_array_elements_text(v_q.accepted_answers) LOOP
          IF lower(regexp_replace(trim(v_acc), '\s+', ' ', 'g')) = v_user_text THEN
            v_is_correct := true;
            EXIT;
          END IF;
        END LOOP;
      ELSIF v_q.correct_answer IS NOT NULL AND v_q.options IS NOT NULL AND array_length(v_q.options, 1) > v_q.correct_answer THEN
        v_is_correct := (v_user_text = lower(regexp_replace(trim(v_q.options[v_q.correct_answer + 1]), '\s+', ' ', 'g')));
      END IF;
    END IF;
  ELSE
    v_sel_idx := (p_payload->>'selectedIndex')::int;
    v_is_correct := (v_sel_idx IS NOT NULL AND v_sel_idx = v_q.correct_answer);
  END IF;

  IF v_is_correct THEN
    v_next_streak := COALESCE(v_part.streak, 0) + 1;
    v_base_pts := v_correct_points;
    v_speed_bonus := ROUND(v_speed_max * GREATEST(0, 1.0 - (v_elapsed_ms::numeric / v_dur_ms::numeric)))::int;
    v_streak_bonus := CASE WHEN v_next_streak >= 2 THEN LEAST(3 * v_streak_step, (v_next_streak - 1) * v_streak_step) ELSE 0 END;
    v_total_pts := v_base_pts + v_speed_bonus + v_streak_bonus;
  ELSE
    v_next_streak := 0;
    v_base_pts := 0;
    v_speed_bonus := 0;
    v_total_pts := 0;
  END IF;

  INSERT INTO public.live_quiz_answers (
    quiz_id, participant_id, user_id, question_id, question_index,
    selected_answer, selected_indices, response_text,
    is_correct, base_points, speed_bonus, points_earned,
    response_time_ms, time_taken, answered_at, is_locked
  ) VALUES (
    p_quiz_id, v_part.id, v_uid, p_question_id, p_question_index,
    (p_payload->>'selectedIndex')::int,
    COALESCE(p_payload->'selectedIndices', '[]'::jsonb),
    p_payload->>'text',
    v_is_correct, v_base_pts, v_speed_bonus + v_streak_bonus, v_total_pts,
    v_elapsed_ms, GREATEST(1, ROUND(v_elapsed_ms / 1000.0)::int), NOW(), true
  )
  ON CONFLICT (quiz_id, participant_id, question_id) DO UPDATE
  SET selected_answer = EXCLUDED.selected_answer,
      selected_indices = EXCLUDED.selected_indices,
      response_text = EXCLUDED.response_text,
      is_correct = EXCLUDED.is_correct,
      base_points = EXCLUDED.base_points,
      speed_bonus = EXCLUDED.speed_bonus,
      points_earned = EXCLUDED.points_earned,
      response_time_ms = EXCLUDED.response_time_ms,
      time_taken = EXCLUDED.time_taken,
      answered_at = NOW()
  RETURNING * INTO v_existing;

  SELECT
    COALESCE(SUM(points_earned), 0)::int,
    COUNT(*) FILTER (WHERE is_correct = true)::int,
    COUNT(*) FILTER (WHERE is_correct = false)::int,
    COALESCE(SUM(response_time_ms), 0)::bigint
  INTO v_score_sum, v_corr_cnt, v_inc_cnt, v_rt_sum
  FROM public.live_quiz_answers
  WHERE quiz_id = p_quiz_id AND participant_id = v_part.id;

  UPDATE public.live_quiz_participants
  SET score = GREATEST(0, v_score_sum),
      correct_count = v_corr_cnt,
      incorrect_count = v_inc_cnt,
      total_response_time_ms = v_rt_sum,
      streak = v_next_streak,
      percentage = ROUND((v_corr_cnt::numeric / GREATEST(1, v_total_qs)::numeric) * 100, 2),
      final_score = GREATEST(0, v_score_sum),
      last_seen_at = NOW()
  WHERE id = v_part.id;

  INSERT INTO public.live_quiz_scores (quiz_id, participant_id, question_index, correct_count, total_points, timestamp)
  VALUES (p_quiz_id, v_part.id, p_question_index, v_corr_cnt, GREATEST(0, v_score_sum), NOW())
  ON CONFLICT (quiz_id, participant_id) DO UPDATE
  SET question_index = EXCLUDED.question_index,
      correct_count = EXCLUDED.correct_count,
      total_points = EXCLUDED.total_points,
      timestamp = NOW();

  RETURN jsonb_build_object(
    'id', v_existing.id,
    'submitted', true,
    'response_time_ms', v_elapsed_ms,
    'is_correct', CASE WHEN v_quiz.reveal_answers_mode = 'after_question' AND v_quiz.answer_revealed THEN v_is_correct ELSE NULL END,
    'points_earned', CASE WHEN v_quiz.leaderboard_mode <> 'none' THEN v_total_pts ELSE NULL END
  );
END;
$$;

-- 12. RPC: Live answer distribution chart (respects chart_visibility_mode)
CREATE OR REPLACE FUNCTION public.live_quiz_get_distribution(
  p_quiz_id uuid,
  p_question_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz public.live_quizzes%ROWTYPE;
  v_part_id uuid;
  v_is_host boolean;
  v_user_submitted boolean := false;
  v_can_view boolean := false;
  v_total_parts integer := 0;
  v_submitted_count integer := 0;
  v_dist jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;

  SELECT * INTO v_quiz FROM public.live_quizzes WHERE id = p_quiz_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Quiz not found'; END IF;

  v_is_host := (v_quiz.creator_id = v_uid);
  SELECT id INTO v_part_id FROM public.live_quiz_participants WHERE quiz_id = p_quiz_id AND user_id = v_uid;

  SELECT EXISTS (
    SELECT 1 FROM public.live_quiz_answers
    WHERE quiz_id = p_quiz_id AND participant_id = v_part_id AND question_id = p_question_id
  ) INTO v_user_submitted;

  SELECT COUNT(*) INTO v_total_parts
  FROM public.live_quiz_participants
  WHERE quiz_id = p_quiz_id AND user_id <> v_quiz.creator_id AND NOT is_removed AND left_at IS NULL;

  SELECT COUNT(*) INTO v_submitted_count
  FROM public.live_quiz_answers a
  JOIN public.live_quiz_participants p ON p.id = a.participant_id
  WHERE a.quiz_id = p_quiz_id
    AND a.question_id = p_question_id
    AND p.user_id <> v_quiz.creator_id
    AND NOT p.is_removed;

  IF v_is_host THEN
    v_can_view := true;
  ELSIF v_quiz.chart_visibility_mode = 'hidden' THEN
    v_can_view := false;
  ELSIF v_quiz.phase = 'completed' THEN
    v_can_view := true;
  ELSIF v_quiz.chart_visibility_mode = 'live' THEN
    v_can_view := true;
  ELSIF v_quiz.chart_visibility_mode = 'after_answer' THEN
    v_can_view := v_user_submitted OR (v_quiz.phase = 'reveal' AND v_quiz.chart_revealed);
  ELSIF v_quiz.chart_visibility_mode = 'after_reveal' THEN
    v_can_view := (v_quiz.phase = 'reveal' AND v_quiz.chart_revealed);
  END IF;

  IF v_can_view THEN
    SELECT COALESCE(jsonb_agg(
      jsonb_build_object(
        'option_index', opt_idx,
        'count', cnt,
        'percentage', CASE WHEN v_submitted_count > 0 THEN ROUND((cnt::numeric / v_submitted_count::numeric) * 100, 1) ELSE 0 END
      )
      ORDER BY opt_idx ASC
    ), '[]'::jsonb)
    INTO v_dist
    FROM (
      SELECT a.selected_answer AS opt_idx, COUNT(*)::int AS cnt
      FROM public.live_quiz_answers a
      JOIN public.live_quiz_participants p ON p.id = a.participant_id
      WHERE a.quiz_id = p_quiz_id
        AND a.question_id = p_question_id
        AND a.selected_answer IS NOT NULL
        AND p.user_id <> v_quiz.creator_id
        AND NOT p.is_removed
      GROUP BY a.selected_answer
    ) buckets;
  END IF;

  RETURN jsonb_build_object(
    'question_id', p_question_id,
    'total_participants', v_total_parts,
    'submitted_count', v_submitted_count,
    'can_view_chart', v_can_view,
    'answer_revealed', v_quiz.answer_revealed OR v_quiz.phase = 'completed',
    'distribution', v_dist
  );
END;
$$;

-- 13. RPC: Full post-quiz Podium & Question Analytics report
CREATE OR REPLACE FUNCTION public.live_quiz_get_session_report(p_quiz_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_quiz public.live_quizzes%ROWTYPE;
  v_is_host boolean;
  v_leaderboard jsonb;
  v_question_stats jsonb;
  v_my_answers jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in required'; END IF;

  SELECT * INTO v_quiz FROM public.live_quizzes WHERE id = p_quiz_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Quiz not found'; END IF;

  v_is_host := (v_quiz.creator_id = v_uid);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', p.id,
      'user_id', p.user_id,
      'username', p.username,
      'score', p.score,
      'percentage', p.percentage,
      'correct_count', p.correct_count,
      'incorrect_count', p.incorrect_count,
      'streak', p.streak,
      'total_response_time_ms', p.total_response_time_ms
    )
    ORDER BY p.score DESC, p.total_response_time_ms ASC
  ), '[]'::jsonb)
  INTO v_leaderboard
  FROM public.live_quiz_participants p
  WHERE p.quiz_id = p_quiz_id
    AND p.user_id <> v_quiz.creator_id
    AND NOT p.is_removed;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'question_id', q.id,
      'question_text', q.question_text,
      'order_index', q.order_index,
      'attempts', COALESCE(st.attempts, 0),
      'correct', COALESCE(st.correct_cnt, 0),
      'accuracy_pct', CASE WHEN COALESCE(st.attempts, 0) > 0 THEN ROUND((st.correct_cnt::numeric / st.attempts::numeric) * 100, 1) ELSE 0 END,
      'avg_response_ms', COALESCE(st.avg_rt, 0)
    )
    ORDER BY q.order_index ASC
  ), '[]'::jsonb)
  INTO v_question_stats
  FROM public.live_quiz_questions q
  LEFT JOIN (
    SELECT
      a.question_id,
      COUNT(*)::int AS attempts,
      COUNT(*) FILTER (WHERE a.is_correct = true)::int AS correct_cnt,
      ROUND(AVG(a.response_time_ms))::int AS avg_rt
    FROM public.live_quiz_answers a
    JOIN public.live_quiz_participants p ON p.id = a.participant_id
    WHERE a.quiz_id = p_quiz_id AND p.user_id <> v_quiz.creator_id
    GROUP BY a.question_id
  ) st ON st.question_id = q.id
  WHERE q.quiz_id = p_quiz_id;

  SELECT COALESCE(jsonb_agg(to_jsonb(a) ORDER BY a.answered_at ASC), '[]'::jsonb)
  INTO v_my_answers
  FROM public.live_quiz_answers a
  WHERE a.quiz_id = p_quiz_id AND a.user_id = v_uid;

  RETURN jsonb_build_object(
    'quiz', to_jsonb(v_quiz),
    'is_host', v_is_host,
    'questions', public.live_quiz_get_questions(p_quiz_id),
    'leaderboard', v_leaderboard,
    'question_stats', v_question_stats,
    'my_answers', v_my_answers
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.live_quiz_server_now()
RETURNS timestamptz
LANGUAGE sql
STABLE
AS $$
  SELECT NOW();
$$;

NOTIFY pgrst, 'reload schema';
