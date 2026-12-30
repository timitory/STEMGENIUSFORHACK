-- ============================================================================
-- STEM GENIUS CLINICAL & PRACTICAL LAB - DATABASE SCHEMA, RLS & SERVER RPCs
-- Migration: 20261214000001_clinical_practical_lab_schema.sql
-- ============================================================================

-- 1. Role helper: checks admin, moderator, tutor role OR verified tutor profile
CREATE OR REPLACE FUNCTION public.is_clinical_educator(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    _user_id IS NOT NULL AND (
      public.has_role(_user_id, 'admin'::app_role)
      OR public.has_role(_user_id, 'moderator'::app_role)
      OR public.has_role(_user_id, 'tutor'::app_role)
      OR EXISTS (
        SELECT 1 FROM public.tutor_profiles tp
        WHERE tp.user_id = _user_id AND tp.verification_status = 'verified'
      )
    );
$$;

-- 2. Examination Templates
CREATE TABLE IF NOT EXISTS public.clinical_exam_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  slug text UNIQUE,
  description text,
  exam_type text NOT NULL CHECK (exam_type IN (
    'steeplechase', 'osce', 'clinical_case', 'viva_voce',
    'anatomy_3d', 'interpretation', 'procedural', 'mock_exam'
  )),
  mode_default text NOT NULL DEFAULT 'practice' CHECK (mode_default IN (
    'practice', 'mock_exam', 'challenge', 'institutional'
  )),
  faculty text,
  programme_id uuid REFERENCES public.academic_programmes(id) ON DELETE SET NULL,
  institution_id uuid REFERENCES public.institutions(id) ON DELETE SET NULL,
  course_id uuid REFERENCES public.university_courses(id) ON DELETE SET NULL,
  source_collection_id uuid REFERENCES public.past_question_collections(id) ON DELETE SET NULL,
  subject text NOT NULL,
  course_discipline text,
  topic text,
  subtopic text,
  difficulty text NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard', 'mixed')),
  total_stations integer NOT NULL DEFAULT 10,
  default_station_seconds integer NOT NULL DEFAULT 60,
  total_duration_seconds integer NOT NULL DEFAULT 600,
  pass_mark_percent numeric(5,2) NOT NULL DEFAULT 50,
  allow_revisit boolean NOT NULL DEFAULT false,
  allow_skip boolean NOT NULL DEFAULT true,
  allow_early_submit boolean NOT NULL DEFAULT true,
  reveal_answers_after boolean NOT NULL DEFAULT true,
  shuffle_stations boolean NOT NULL DEFAULT false,
  is_published boolean NOT NULL DEFAULT false,
  is_ai_generated boolean NOT NULL DEFAULT false,
  approval_status text NOT NULL DEFAULT 'draft' CHECK (approval_status IN (
    'draft', 'pending_review', 'approved', 'archived'
  )),
  scheduled_start timestamptz,
  scheduled_end timestamptz,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clinical_templates_type_pub
  ON public.clinical_exam_templates (exam_type, is_published, approval_status);
CREATE INDEX IF NOT EXISTS idx_clinical_templates_subject
  ON public.clinical_exam_templates (subject, topic);

-- 3. Clinical Exam Stations (safe student-facing fields only; private examiner notes & answer keys live in clinical_station_answer_keys)
CREATE TABLE IF NOT EXISTS public.clinical_exam_stations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid REFERENCES public.clinical_exam_templates(id) ON DELETE CASCADE,
  station_order integer NOT NULL DEFAULT 0,
  station_type text NOT NULL CHECK (station_type IN (
    'steeplechase', 'osce', 'clinical_case', 'viva_voce',
    'anatomy_3d', 'interpretation', 'procedural'
  )),
  title text NOT NULL,
  subject text NOT NULL,
  topic text,
  subtopic text,
  difficulty text NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
  duration_seconds integer NOT NULL DEFAULT 60,
  candidate_instructions text,
  question_prompt text NOT NULL,
  question_format text NOT NULL DEFAULT 'mcq' CHECK (question_format IN (
    'mcq', 'single_answer', 'multiple_response', 'short_answer',
    'image_id', 'diagram_label', 'clinical_interpretation', 'matching',
    'numerical', 'structured', 'osce_encounter', 'case_simulation',
    'viva_oral', 'anatomy_3d_pin', 'procedural_checklist'
  )),
  options jsonb NOT NULL DEFAULT '[]'::jsonb,
  pins_or_hotspots jsonb NOT NULL DEFAULT '[]'::jsonb,
  anatomy_model_key text,
  clinical_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  max_marks numeric(6,2) NOT NULL DEFAULT 10,
  is_published boolean NOT NULL DEFAULT false,
  is_ai_generated boolean NOT NULL DEFAULT false,
  approval_status text NOT NULL DEFAULT 'draft' CHECK (approval_status IN (
    'draft', 'pending_review', 'approved', 'archived'
  )),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clinical_stations_template_order
  ON public.clinical_exam_stations (template_id, station_order);
CREATE INDEX IF NOT EXISTS idx_clinical_stations_type_subject
  ON public.clinical_exam_stations (station_type, subject, topic, is_published);

-- 4. Protected Answer Keys & Private Examiner Notes (NO student SELECT!)
CREATE TABLE IF NOT EXISTS public.clinical_station_answer_keys (
  station_id uuid PRIMARY KEY REFERENCES public.clinical_exam_stations(id) ON DELETE CASCADE,
  correct_answer jsonb NOT NULL DEFAULT '{}'::jsonb,
  explanation text,
  model_answer text,
  examiner_instructions text,
  marking_notes text,
  critical_safety_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Station Media Assets (images, diagrams, ECGs, radiology, histology, 3D models, videos, audio)
CREATE TABLE IF NOT EXISTS public.clinical_station_media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid NOT NULL REFERENCES public.clinical_exam_stations(id) ON DELETE CASCADE,
  media_type text NOT NULL CHECK (media_type IN (
    'image', 'diagram', 'ecg', 'radiology', 'histology',
    'pathology', 'video', 'audio', 'model_3d'
  )),
  title text,
  caption text,
  storage_bucket text DEFAULT 'clinical-lab-media',
  storage_path text,
  public_url text,
  angle_label text DEFAULT 'Primary View',
  annotations jsonb NOT NULL DEFAULT '[]'::jsonb,
  display_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clinical_media_station
  ON public.clinical_station_media (station_id, display_order);

-- 6. OSCE Simulated Patient Profiles (protected from direct student SELECT so hidden history stays secret)
CREATE TABLE IF NOT EXISTS public.clinical_patient_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid UNIQUE NOT NULL REFERENCES public.clinical_exam_stations(id) ON DELETE CASCADE,
  patient_name text NOT NULL,
  age integer NOT NULL,
  gender text NOT NULL,
  occupation text,
  presenting_complaint text NOT NULL,
  personality text NOT NULL DEFAULT 'cooperative' CHECK (personality IN (
    'cooperative', 'anxious', 'confused', 'reluctant', 'talkative', 'communication_difficulty'
  )),
  voice_id text DEFAULT 'zainab',
  demographics jsonb NOT NULL DEFAULT '{}'::jsonb,
  symptom_history jsonb NOT NULL DEFAULT '{}'::jsonb,
  past_medical_history jsonb NOT NULL DEFAULT '{}'::jsonb,
  medication_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  allergies jsonb NOT NULL DEFAULT '[]'::jsonb,
  family_history jsonb NOT NULL DEFAULT '{}'::jsonb,
  social_history jsonb NOT NULL DEFAULT '{}'::jsonb,
  risk_factors jsonb NOT NULL DEFAULT '[]'::jsonb,
  examination_findings jsonb NOT NULL DEFAULT '{}'::jsonb,
  investigation_results jsonb NOT NULL DEFAULT '{}'::jsonb,
  hidden_information jsonb NOT NULL DEFAULT '[]'::jsonb,
  opening_statement text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Assessment Rubrics (editable by educators/admins; readable by students post-exam or in practice mode)
CREATE TABLE IF NOT EXISTS public.clinical_assessment_rubrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid NOT NULL REFERENCES public.clinical_exam_stations(id) ON DELETE CASCADE,
  category text NOT NULL,
  criterion_text text NOT NULL,
  max_marks numeric(5,2) NOT NULL DEFAULT 5,
  is_critical_safety boolean NOT NULL DEFAULT false,
  check_type text NOT NULL DEFAULT 'ai_semantic' CHECK (check_type IN (
    'deterministic_action', 'ai_semantic', 'examiner_manual'
  )),
  expected_concepts jsonb NOT NULL DEFAULT '[]'::jsonb,
  display_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clinical_rubrics_station
  ON public.clinical_assessment_rubrics (station_id, display_order);

-- 8. Clinical Case Scenarios (protected from direct student SELECT so investigation results & diagnosis stay hidden until unlocked)
CREATE TABLE IF NOT EXISTS public.clinical_case_scenarios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  station_id uuid UNIQUE NOT NULL REFERENCES public.clinical_exam_stations(id) ON DELETE CASCADE,
  patient_summary text NOT NULL,
  vitals jsonb NOT NULL DEFAULT '{}'::jsonb,
  stages jsonb NOT NULL DEFAULT '[]'::jsonb,
  available_investigations jsonb NOT NULL DEFAULT '[]'::jsonb,
  differential_options jsonb NOT NULL DEFAULT '[]'::jsonb,
  correct_diagnosis text NOT NULL,
  management_plan jsonb NOT NULL DEFAULT '{}'::jsonb,
  complications jsonb NOT NULL DEFAULT '[]'::jsonb,
  emergency_red_flags jsonb NOT NULL DEFAULT '[]'::jsonb,
  clinical_references text,
  is_reviewed boolean NOT NULL DEFAULT false,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Multiplayer & Institutional Examination Rooms
CREATE TABLE IF NOT EXISTS public.clinical_exam_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_code text UNIQUE NOT NULL,
  title text NOT NULL,
  template_id uuid REFERENCES public.clinical_exam_templates(id) ON DELETE SET NULL,
  host_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  exam_type text NOT NULL DEFAULT 'steeplechase',
  is_public boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'active', 'completed')),
  station_ids uuid[] NOT NULL DEFAULT '{}',
  station_duration_seconds integer NOT NULL DEFAULT 45,
  max_participants integer NOT NULL DEFAULT 50,
  scheduled_start timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 10. Student Examination Attempts (Server-authoritative timestamps & recovery)
CREATE TABLE IF NOT EXISTS public.clinical_exam_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  template_id uuid REFERENCES public.clinical_exam_templates(id) ON DELETE SET NULL,
  room_id uuid REFERENCES public.clinical_exam_rooms(id) ON DELETE SET NULL,
  exam_type text NOT NULL,
  mode text NOT NULL DEFAULT 'practice' CHECK (mode IN (
    'practice', 'mock_exam', 'challenge', 'institutional'
  )),
  title text NOT NULL,
  subject text NOT NULL,
  topic text,
  difficulty text DEFAULT 'medium',
  station_ids uuid[] NOT NULL DEFAULT '{}',
  current_station_index integer NOT NULL DEFAULT 0,
  station_durations jsonb NOT NULL DEFAULT '{}'::jsonb,
  station_started_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  submitted_at timestamptz,
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN (
    'in_progress', 'completed', 'expired', 'abandoned'
  )),
  allow_revisit boolean NOT NULL DEFAULT false,
  allow_skip boolean NOT NULL DEFAULT true,
  allow_early_submit boolean NOT NULL DEFAULT true,
  reveal_answers_after boolean NOT NULL DEFAULT true,
  total_score numeric(8,2) NOT NULL DEFAULT 0,
  max_score numeric(8,2) NOT NULL DEFAULT 0,
  percentage numeric(5,2) NOT NULL DEFAULT 0,
  correct_count integer NOT NULL DEFAULT 0,
  incorrect_count integer NOT NULL DEFAULT 0,
  unanswered_count integer NOT NULL DEFAULT 0,
  time_taken_seconds integer NOT NULL DEFAULT 0,
  topic_breakdown jsonb NOT NULL DEFAULT '{}'::jsonb,
  ai_summary_feedback jsonb NOT NULL DEFAULT '{}'::jsonb,
  activity_log jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clinical_attempts_user_created
  ON public.clinical_exam_attempts (user_id, created_at DESC);

-- 11. Room Participants
CREATE TABLE IF NOT EXISTS public.clinical_exam_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.clinical_exam_rooms(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  is_ready boolean NOT NULL DEFAULT false,
  attempt_id uuid REFERENCES public.clinical_exam_attempts(id) ON DELETE SET NULL,
  score numeric(8,2) NOT NULL DEFAULT 0,
  percentage numeric(5,2) NOT NULL DEFAULT 0,
  joined_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  UNIQUE (room_id, user_id)
);

-- 12. Station Responses (Answers, OSCE transcripts, Viva turns, Rubric grading)
CREATE TABLE IF NOT EXISTS public.clinical_station_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  attempt_id uuid NOT NULL REFERENCES public.clinical_exam_attempts(id) ON DELETE CASCADE,
  station_id uuid NOT NULL REFERENCES public.clinical_exam_stations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  station_index integer NOT NULL DEFAULT 0,
  response_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  conversation_history jsonb NOT NULL DEFAULT '[]'::jsonb,
  revealed_investigations jsonb NOT NULL DEFAULT '[]'::jsonb,
  time_spent_seconds integer NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  submitted_at timestamptz,
  is_correct boolean,
  score_awarded numeric(6,2) NOT NULL DEFAULT 0,
  max_marks numeric(6,2) NOT NULL DEFAULT 10,
  grading_status text NOT NULL DEFAULT 'pending' CHECK (grading_status IN (
    'pending', 'auto_graded', 'ai_graded', 'flagged_for_review', 'educator_overridden'
  )),
  rubric_breakdown jsonb NOT NULL DEFAULT '[]'::jsonb,
  ai_feedback jsonb NOT NULL DEFAULT '{}'::jsonb,
  educator_override_score numeric(6,2),
  educator_override_notes text,
  overridden_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  overridden_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (attempt_id, station_id)
);

CREATE INDEX IF NOT EXISTS idx_clinical_responses_attempt
  ON public.clinical_station_responses (attempt_id, station_index);

-- 13. Procedural Skills Video & Checklist Submissions
CREATE TABLE IF NOT EXISTS public.clinical_skill_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  station_id uuid REFERENCES public.clinical_exam_stations(id) ON DELETE SET NULL,
  procedure_key text NOT NULL,
  procedure_name text NOT NULL,
  video_storage_path text,
  video_url text,
  checklist_self_eval jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text,
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN (
    'submitted', 'ai_prechecked', 'reviewed', 'passed', 'needs_practice'
  )),
  ai_preliminary_observations jsonb NOT NULL DEFAULT '{}'::jsonb,
  reviewer_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewer_score numeric(5,2),
  reviewer_feedback text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_clinical_skill_sub_user
  ON public.clinical_skill_submissions (user_id, created_at DESC);

-- 14. Audit Logs for Clinical Lab Admin/Educator Actions
CREATE TABLE IF NOT EXISTS public.clinical_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- ENABLE ROW LEVEL SECURITY ON ALL NEW TABLES
-- ============================================================================
ALTER TABLE public.clinical_exam_templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_exam_stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_station_answer_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_station_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_patient_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_assessment_rubrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_case_scenarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_exam_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_exam_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_exam_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_station_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_skill_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clinical_audit_logs ENABLE ROW LEVEL SECURITY;

-- ============================================================================
-- RLS POLICIES
-- ============================================================================

-- Templates
DROP POLICY IF EXISTS "Published clinical templates readable by authenticated" ON public.clinical_exam_templates;
CREATE POLICY "Published clinical templates readable by authenticated"
  ON public.clinical_exam_templates FOR SELECT TO authenticated
  USING (
    (is_published = true AND approval_status = 'approved')
    OR created_by = auth.uid()
    OR public.is_clinical_educator(auth.uid())
  );

DROP POLICY IF EXISTS "Educators manage clinical templates" ON public.clinical_exam_templates;
CREATE POLICY "Educators manage clinical templates"
  ON public.clinical_exam_templates FOR ALL TO authenticated
  USING (public.is_clinical_educator(auth.uid()) OR created_by = auth.uid())
  WITH CHECK (public.is_clinical_educator(auth.uid()));

-- Stations (student-safe fields only)
DROP POLICY IF EXISTS "Published clinical stations readable" ON public.clinical_exam_stations;
CREATE POLICY "Published clinical stations readable"
  ON public.clinical_exam_stations FOR SELECT TO authenticated
  USING (
    (is_published = true AND approval_status = 'approved')
    OR created_by = auth.uid()
    OR public.is_clinical_educator(auth.uid())
  );

DROP POLICY IF EXISTS "Educators manage clinical stations" ON public.clinical_exam_stations;
CREATE POLICY "Educators manage clinical stations"
  ON public.clinical_exam_stations FOR ALL TO authenticated
  USING (public.is_clinical_educator(auth.uid()) OR created_by = auth.uid())
  WITH CHECK (public.is_clinical_educator(auth.uid()));

-- Answer Keys: STRICTLY educators/admins ONLY (students NEVER read this directly)
DROP POLICY IF EXISTS "Only educators access clinical answer keys" ON public.clinical_station_answer_keys;
CREATE POLICY "Only educators access clinical answer keys"
  ON public.clinical_station_answer_keys FOR ALL TO authenticated
  USING (public.is_clinical_educator(auth.uid()))
  WITH CHECK (public.is_clinical_educator(auth.uid()));

-- Media
DROP POLICY IF EXISTS "Published clinical media readable" ON public.clinical_station_media;
CREATE POLICY "Published clinical media readable"
  ON public.clinical_station_media FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.clinical_exam_stations s
      WHERE s.id = clinical_station_media.station_id
        AND ((s.is_published = true AND s.approval_status = 'approved') OR public.is_clinical_educator(auth.uid()))
    )
  );

DROP POLICY IF EXISTS "Educators manage clinical media" ON public.clinical_station_media;
CREATE POLICY "Educators manage clinical media"
  ON public.clinical_station_media FOR ALL TO authenticated
  USING (public.is_clinical_educator(auth.uid()))
  WITH CHECK (public.is_clinical_educator(auth.uid()));

-- Patient Profiles: STRICTLY educators/admins/service_role ONLY (students get safe header via RPC, AI reads server-side)
DROP POLICY IF EXISTS "Only educators access full patient profiles" ON public.clinical_patient_profiles;
CREATE POLICY "Only educators access full patient profiles"
  ON public.clinical_patient_profiles FOR ALL TO authenticated
  USING (public.is_clinical_educator(auth.uid()))
  WITH CHECK (public.is_clinical_educator(auth.uid()));

-- Rubrics (criteria visible to educators; students see rubric criteria through attempt results/practice)
DROP POLICY IF EXISTS "Published rubrics readable" ON public.clinical_assessment_rubrics;
CREATE POLICY "Published rubrics readable"
  ON public.clinical_assessment_rubrics FOR SELECT TO authenticated
  USING (
    public.is_clinical_educator(auth.uid())
    OR EXISTS (
      SELECT 1 FROM public.clinical_exam_stations s
      WHERE s.id = clinical_assessment_rubrics.station_id
        AND s.is_published = true AND s.approval_status = 'approved'
    )
  );

DROP POLICY IF EXISTS "Educators manage clinical rubrics" ON public.clinical_assessment_rubrics;
CREATE POLICY "Educators manage clinical rubrics"
  ON public.clinical_assessment_rubrics FOR ALL TO authenticated
  USING (public.is_clinical_educator(auth.uid()))
  WITH CHECK (public.is_clinical_educator(auth.uid()));

-- Case Scenarios: STRICTLY educators/admins/service_role ONLY
DROP POLICY IF EXISTS "Only educators access full case scenarios" ON public.clinical_case_scenarios;
CREATE POLICY "Only educators access full case scenarios"
  ON public.clinical_case_scenarios FOR ALL TO authenticated
  USING (public.is_clinical_educator(auth.uid()))
  WITH CHECK (public.is_clinical_educator(auth.uid()));

-- Exam Rooms
DROP POLICY IF EXISTS "Rooms readable by authenticated" ON public.clinical_exam_rooms;
CREATE POLICY "Rooms readable by authenticated"
  ON public.clinical_exam_rooms FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Users create clinical rooms" ON public.clinical_exam_rooms;
CREATE POLICY "Users create clinical rooms"
  ON public.clinical_exam_rooms FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = host_id);

DROP POLICY IF EXISTS "Hosts or educators update clinical rooms" ON public.clinical_exam_rooms;
CREATE POLICY "Hosts or educators update clinical rooms"
  ON public.clinical_exam_rooms FOR UPDATE TO authenticated
  USING (auth.uid() = host_id OR public.is_clinical_educator(auth.uid()));

-- Room Participants
DROP POLICY IF EXISTS "Participants readable in rooms" ON public.clinical_exam_participants;
CREATE POLICY "Participants readable in rooms"
  ON public.clinical_exam_participants FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Users join rooms as themselves" ON public.clinical_exam_participants;
CREATE POLICY "Users join rooms as themselves"
  ON public.clinical_exam_participants FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users update own room participant row" ON public.clinical_exam_participants;
CREATE POLICY "Users update own room participant row"
  ON public.clinical_exam_participants FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.is_clinical_educator(auth.uid()));

-- Exam Attempts
DROP POLICY IF EXISTS "Students view own attempts and educators view all" ON public.clinical_exam_attempts;
CREATE POLICY "Students view own attempts and educators view all"
  ON public.clinical_exam_attempts FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_clinical_educator(auth.uid()));

DROP POLICY IF EXISTS "Students create own attempts" ON public.clinical_exam_attempts;
CREATE POLICY "Students create own attempts"
  ON public.clinical_exam_attempts FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Students update own active attempts" ON public.clinical_exam_attempts;
CREATE POLICY "Students update own active attempts"
  ON public.clinical_exam_attempts FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.is_clinical_educator(auth.uid()));

-- Station Responses
DROP POLICY IF EXISTS "Students view own responses and educators view all" ON public.clinical_station_responses;
CREATE POLICY "Students view own responses and educators view all"
  ON public.clinical_station_responses FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_clinical_educator(auth.uid()));

DROP POLICY IF EXISTS "Students insert own responses" ON public.clinical_station_responses;
CREATE POLICY "Students insert own responses"
  ON public.clinical_station_responses FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Students update own in-progress responses or educators override" ON public.clinical_station_responses;
CREATE POLICY "Students update own in-progress responses or educators override"
  ON public.clinical_station_responses FOR UPDATE TO authenticated
  USING (
    public.is_clinical_educator(auth.uid())
    OR (
      auth.uid() = user_id
      AND EXISTS (
        SELECT 1 FROM public.clinical_exam_attempts a
        WHERE a.id = clinical_station_responses.attempt_id AND a.status = 'in_progress'
      )
    )
  );

-- Skill Submissions
DROP POLICY IF EXISTS "Students view own skill submissions and educators view all" ON public.clinical_skill_submissions;
CREATE POLICY "Students view own skill submissions and educators view all"
  ON public.clinical_skill_submissions FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_clinical_educator(auth.uid()));

DROP POLICY IF EXISTS "Students create own skill submissions" ON public.clinical_skill_submissions;
CREATE POLICY "Students create own skill submissions"
  ON public.clinical_skill_submissions FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Educators review skill submissions" ON public.clinical_skill_submissions;
CREATE POLICY "Educators review skill submissions"
  ON public.clinical_skill_submissions FOR UPDATE TO authenticated
  USING (auth.uid() = user_id OR public.is_clinical_educator(auth.uid()));

-- Audit logs
DROP POLICY IF EXISTS "Educators insert and view clinical audit logs" ON public.clinical_audit_logs;
CREATE POLICY "Educators insert and view clinical audit logs"
  ON public.clinical_audit_logs FOR ALL TO authenticated
  USING (public.is_clinical_educator(auth.uid()))
  WITH CHECK (public.is_clinical_educator(auth.uid()));

-- ============================================================================
-- STORAGE BUCKET: clinical-lab-media
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('clinical-lab-media', 'clinical-lab-media', false, 52428800)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "Authenticated users read clinical lab media" ON storage.objects;
CREATE POLICY "Authenticated users read clinical lab media"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'clinical-lab-media');

DROP POLICY IF EXISTS "Users upload procedure videos and educators upload station media" ON storage.objects;
CREATE POLICY "Users upload procedure videos and educators upload station media"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'clinical-lab-media'
    AND (
      public.is_clinical_educator(auth.uid())
      OR (storage.foldername(name))[1] = 'procedure-submissions'
    )
  );

DROP POLICY IF EXISTS "Educators delete clinical lab media" ON storage.objects;
CREATE POLICY "Educators delete clinical lab media"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'clinical-lab-media'
    AND (
      public.is_clinical_educator(auth.uid())
      OR (storage.foldername(name))[2] = auth.uid()::text
    )
  );

-- ============================================================================
-- ENABLE REALTIME FOR MULTIPLAYER ROOMS
-- ============================================================================
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'clinical_exam_rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.clinical_exam_rooms;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'clinical_exam_participants'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.clinical_exam_participants;
  END IF;
END $$;

-- ============================================================================
-- SERVER-AUTHORITATIVE RPCs
-- ============================================================================

-- Helper: returns sanitized station JSON (strips answer keys & hidden patient/case secrets)
CREATE OR REPLACE FUNCTION public.get_sanitized_clinical_stations(p_station_ids uuid[])
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', s.id,
        'template_id', s.template_id,
        'station_order', s.station_order,
        'station_type', s.station_type,
        'title', s.title,
        'subject', s.subject,
        'topic', s.topic,
        'subtopic', s.subtopic,
        'difficulty', s.difficulty,
        'duration_seconds', s.duration_seconds,
        'candidate_instructions', s.candidate_instructions,
        'question_prompt', s.question_prompt,
        'question_format', s.question_format,
        'options', s.options,
        'pins_or_hotspots', s.pins_or_hotspots,
        'anatomy_model_key', s.anatomy_model_key,
        'clinical_data', s.clinical_data,
        'max_marks', s.max_marks,
        'media', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', m.id,
              'media_type', m.media_type,
              'title', m.title,
              'caption', m.caption,
              'public_url', m.public_url,
              'storage_path', m.storage_path,
              'angle_label', m.angle_label,
              'annotations', m.annotations
            ) ORDER BY m.display_order
          )
          FROM public.clinical_station_media m
          WHERE m.station_id = s.id
        ), '[]'::jsonb),
        'patient_header', (
          SELECT jsonb_build_object(
            'patient_name', p.patient_name,
            'age', p.age,
            'gender', p.gender,
            'occupation', p.occupation,
            'presenting_complaint', p.presenting_complaint,
            'personality', p.personality,
            'voice_id', p.voice_id,
            'opening_statement', p.opening_statement
          )
          FROM public.clinical_patient_profiles p
          WHERE p.station_id = s.id
        ),
        'case_header', (
          SELECT jsonb_build_object(
            'patient_summary', c.patient_summary,
            'vitals', c.vitals,
            'available_investigations', COALESCE((
              SELECT jsonb_agg(
                jsonb_build_object(
                  'id', inv->>'id',
                  'name', inv->>'name',
                  'category', inv->>'category',
                  'cost_label', inv->>'cost_label'
                )
              )
              FROM jsonb_array_elements(c.available_investigations) inv
            ), '[]'::jsonb),
            'differential_options', c.differential_options
          )
          FROM public.clinical_case_scenarios c
          WHERE c.station_id = s.id
        ),
        'rubric_summary', COALESCE((
          SELECT jsonb_agg(
            jsonb_build_object(
              'id', r.id,
              'category', r.category,
              'criterion_text', r.criterion_text,
              'max_marks', r.max_marks,
              'is_critical_safety', r.is_critical_safety
            ) ORDER BY r.display_order
          )
          FROM public.clinical_assessment_rubrics r
          WHERE r.station_id = s.id
        ), '[]'::jsonb)
      )
      ORDER BY array_position(p_station_ids, s.id)
    ),
    '[]'::jsonb
  )
  FROM public.clinical_exam_stations s
  WHERE s.id = ANY(p_station_ids);
$$;

-- RPC 1: Start an exam attempt (template-based OR dynamic custom configuration)
CREATE OR REPLACE FUNCTION public.start_clinical_exam_attempt(
  p_template_id uuid DEFAULT NULL,
  p_room_id uuid DEFAULT NULL,
  p_exam_type text DEFAULT 'steeplechase',
  p_mode text DEFAULT 'practice',
  p_subject text DEFAULT NULL,
  p_topic text DEFAULT NULL,
  p_difficulty text DEFAULT NULL,
  p_station_count integer DEFAULT 10,
  p_station_seconds integer DEFAULT 60,
  p_allow_revisit boolean DEFAULT NULL,
  p_reveal_answers_after boolean DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_template public.clinical_exam_templates%ROWTYPE;
  v_station_ids uuid[];
  v_durations jsonb := '{}'::jsonb;
  v_total_seconds integer := 0;
  v_max_score numeric(8,2) := 0;
  v_attempt_id uuid;
  v_title text;
  v_subject text;
  v_allow_revisit boolean;
  v_allow_skip boolean := true;
  v_allow_early_submit boolean := true;
  v_reveal_after boolean;
  v_s record;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_template_id IS NOT NULL THEN
    SELECT * INTO v_template
    FROM public.clinical_exam_templates
    WHERE id = p_template_id
      AND ((is_published = true AND approval_status = 'approved') OR public.is_clinical_educator(v_user_id));
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Exam template not found or not published';
    END IF;

    SELECT array_agg(id ORDER BY CASE WHEN v_template.shuffle_stations THEN random() ELSE station_order END)
    INTO v_station_ids
    FROM public.clinical_exam_stations
    WHERE template_id = p_template_id
      AND ((is_published = true AND approval_status = 'approved') OR public.is_clinical_educator(v_user_id));

    v_title := v_template.title;
    v_subject := v_template.subject;
    v_allow_revisit := COALESCE(p_allow_revisit, CASE WHEN p_mode = 'practice' THEN true ELSE v_template.allow_revisit END);
    v_allow_skip := v_template.allow_skip;
    v_allow_early_submit := v_template.allow_early_submit;
    v_reveal_after := COALESCE(p_reveal_answers_after, v_template.reveal_answers_after);
  ELSE
    SELECT array_agg(id) INTO v_station_ids
    FROM (
      SELECT s.id
      FROM public.clinical_exam_stations s
      WHERE s.is_published = true
        AND s.approval_status = 'approved'
        AND (p_exam_type IS NULL OR p_exam_type = 'mock_exam' OR s.station_type = p_exam_type)
        AND (p_subject IS NULL OR p_subject = 'all' OR lower(s.subject) = lower(p_subject))
        AND (p_topic IS NULL OR p_topic = 'all' OR lower(s.topic) = lower(p_topic))
        AND (p_difficulty IS NULL OR p_difficulty = 'mixed' OR s.difficulty = p_difficulty)
      ORDER BY random()
      LIMIT GREATEST(1, LEAST(COALESCE(p_station_count, 10), 50))
    ) sub;

    v_title := COALESCE(p_subject, 'Clinical') || ' ' || initcap(replace(COALESCE(p_exam_type, 'practical'), '_', ' '));
    v_subject := COALESCE(NULLIF(p_subject, 'all'), 'Mixed Clinical Sciences');
    v_allow_revisit := COALESCE(p_allow_revisit, p_mode = 'practice');
    v_reveal_after := COALESCE(p_reveal_answers_after, true);
  END IF;

  IF v_station_ids IS NULL OR array_length(v_station_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'No published stations match the selected criteria';
  END IF;

  FOR v_s IN
    SELECT id, duration_seconds, max_marks
    FROM public.clinical_exam_stations
    WHERE id = ANY(v_station_ids)
  LOOP
    v_durations := v_durations || jsonb_build_object(
      v_s.id::text,
      COALESCE(NULLIF(p_station_seconds, 0), v_s.duration_seconds, 60)
    );
    v_total_seconds := v_total_seconds + COALESCE(NULLIF(p_station_seconds, 0), v_s.duration_seconds, 60);
    v_max_score := v_max_score + COALESCE(v_s.max_marks, 10);
  END LOOP;

  INSERT INTO public.clinical_exam_attempts (
    user_id, template_id, room_id, exam_type, mode, title, subject, topic, difficulty,
    station_ids, current_station_index, station_durations, station_started_at,
    started_at, expires_at, status, allow_revisit, allow_skip, allow_early_submit,
    reveal_answers_after, max_score
  ) VALUES (
    v_user_id, p_template_id, p_room_id, COALESCE(v_template.exam_type, p_exam_type),
    COALESCE(p_mode, 'practice'), v_title, v_subject, p_topic, COALESCE(p_difficulty, 'medium'),
    v_station_ids, 0, v_durations, now(),
    now(), now() + make_interval(secs => GREATEST(v_total_seconds, 60)), 'in_progress',
    v_allow_revisit, v_allow_skip, v_allow_early_submit, v_reveal_after, v_max_score
  )
  RETURNING id INTO v_attempt_id;

  IF p_room_id IS NOT NULL THEN
    UPDATE public.clinical_exam_participants
    SET attempt_id = v_attempt_id
    WHERE room_id = p_room_id AND user_id = v_user_id;
  END IF;

  RETURN public.get_clinical_attempt_state(v_attempt_id);
END;
$$;

-- RPC 2: Recover attempt state cleanly on browser refresh
CREATE OR REPLACE FUNCTION public.get_clinical_attempt_state(p_attempt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_attempt public.clinical_exam_attempts%ROWTYPE;
  v_stations jsonb;
  v_responses jsonb;
  v_answer_keys jsonb := '{}'::jsonb;
  v_remaining_seconds integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_attempt
  FROM public.clinical_exam_attempts
  WHERE id = p_attempt_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found';
  END IF;

  IF v_attempt.user_id <> v_user_id AND NOT public.is_clinical_educator(v_user_id) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  v_remaining_seconds := GREATEST(0, EXTRACT(EPOCH FROM (v_attempt.expires_at - now()))::integer);
  v_stations := public.get_sanitized_clinical_stations(v_attempt.station_ids);

  SELECT COALESCE(
    jsonb_object_agg(
      r.station_id::text,
      jsonb_build_object(
        'id', r.id,
        'station_id', r.station_id,
        'station_index', r.station_index,
        'response_payload', r.response_payload,
        'conversation_history', r.conversation_history,
        'revealed_investigations', r.revealed_investigations,
        'time_spent_seconds', r.time_spent_seconds,
        'is_correct', r.is_correct,
        'score_awarded', r.score_awarded,
        'max_marks', r.max_marks,
        'grading_status', r.grading_status,
        'rubric_breakdown', r.rubric_breakdown,
        'ai_feedback', r.ai_feedback,
        'educator_override_score', r.educator_override_score,
        'educator_override_notes', r.educator_override_notes
      )
    ),
    '{}'::jsonb
  ) INTO v_responses
  FROM public.clinical_station_responses r
  WHERE r.attempt_id = p_attempt_id;

  -- Only reveal answer keys AFTER completion if allowed (or to educators)
  IF (v_attempt.status IN ('completed', 'expired') AND v_attempt.reveal_answers_after = true)
     OR public.is_clinical_educator(v_user_id) THEN
    SELECT COALESCE(
      jsonb_object_agg(
        ak.station_id::text,
        jsonb_build_object(
          'correct_answer', ak.correct_answer,
          'explanation', ak.explanation,
          'model_answer', ak.model_answer
        )
      ),
      '{}'::jsonb
    ) INTO v_answer_keys
    FROM public.clinical_station_answer_keys ak
    WHERE ak.station_id = ANY(v_attempt.station_ids);
  END IF;

  RETURN jsonb_build_object(
    'attempt', to_jsonb(v_attempt),
    'server_now', now(),
    'remaining_seconds', v_remaining_seconds,
    'stations', v_stations,
    'responses', v_responses,
    'answer_keys', v_answer_keys
  );
END;
$$;

-- RPC 3: Save station response and update server navigation pointer
CREATE OR REPLACE FUNCTION public.save_clinical_station_response(
  p_attempt_id uuid,
  p_station_id uuid,
  p_station_index integer,
  p_response_payload jsonb,
  p_time_spent_seconds integer DEFAULT 0,
  p_next_station_index integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_attempt public.clinical_exam_attempts%ROWTYPE;
  v_max_marks numeric(6,2);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_attempt FROM public.clinical_exam_attempts WHERE id = p_attempt_id;
  IF NOT FOUND OR v_attempt.user_id <> v_user_id THEN
    RAISE EXCEPTION 'Attempt not found or unauthorized';
  END IF;
  IF v_attempt.status <> 'in_progress' THEN
    RAISE EXCEPTION 'Attempt is no longer active';
  END IF;

  SELECT max_marks INTO v_max_marks FROM public.clinical_exam_stations WHERE id = p_station_id;

  INSERT INTO public.clinical_station_responses (
    attempt_id, station_id, user_id, station_index, response_payload,
    time_spent_seconds, submitted_at, max_marks
  ) VALUES (
    p_attempt_id, p_station_id, v_user_id, p_station_index,
    COALESCE(p_response_payload, '{}'::jsonb),
    GREATEST(0, COALESCE(p_time_spent_seconds, 0)),
    now(),
    COALESCE(v_max_marks, 10)
  )
  ON CONFLICT (attempt_id, station_id)
  DO UPDATE SET
    response_payload = EXCLUDED.response_payload,
    time_spent_seconds = GREATEST(clinical_station_responses.time_spent_seconds, EXCLUDED.time_spent_seconds),
    submitted_at = now(),
    updated_at = now();

  IF p_next_station_index IS NOT NULL THEN
    UPDATE public.clinical_exam_attempts
    SET
      current_station_index = LEAST(GREATEST(p_next_station_index, 0), GREATEST(array_length(station_ids, 1) - 1, 0)),
      station_started_at = now(),
      updated_at = now()
    WHERE id = p_attempt_id;
  END IF;

  RETURN jsonb_build_object('ok', true, 'saved_at', now());
END;
$$;

-- RPC 4: Server-authoritative deterministic grading & exam completion
CREATE OR REPLACE FUNCTION public.submit_clinical_exam_attempt(p_attempt_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_attempt public.clinical_exam_attempts%ROWTYPE;
  v_sid uuid;
  v_station public.clinical_exam_stations%ROWTYPE;
  v_ak public.clinical_station_answer_keys%ROWTYPE;
  v_resp public.clinical_station_responses%ROWTYPE;
  v_has_resp boolean;
  v_is_correct boolean;
  v_score numeric(6,2);
  v_total_score numeric(8,2) := 0;
  v_max_score numeric(8,2) := 0;
  v_correct_count integer := 0;
  v_incorrect_count integer := 0;
  v_unanswered_count integer := 0;
  v_topic_map jsonb := '{}'::jsonb;
  v_topic_key text;
  v_topic_entry jsonb;
  v_idx integer := 0;
  v_user_text text;
  v_expected_text text;
  v_aliases jsonb;
  v_alias text;
  v_num_val numeric;
  v_target_num numeric;
  v_tol numeric;
  v_user_arr jsonb;
  v_exp_arr jsonb;
  v_time_taken integer;
  v_pct numeric(5,2);
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_attempt FROM public.clinical_exam_attempts WHERE id = p_attempt_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Attempt not found';
  END IF;
  IF v_attempt.user_id <> v_user_id AND NOT public.is_clinical_educator(v_user_id) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  IF v_attempt.status IN ('completed', 'expired') THEN
    RETURN public.get_clinical_attempt_state(p_attempt_id);
  END IF;

  FOREACH v_sid IN ARRAY v_attempt.station_ids LOOP
    SELECT * INTO v_station FROM public.clinical_exam_stations WHERE id = v_sid;
    SELECT * INTO v_ak FROM public.clinical_station_answer_keys WHERE station_id = v_sid;
    SELECT * INTO v_resp FROM public.clinical_station_responses
      WHERE attempt_id = p_attempt_id AND station_id = v_sid;
    v_has_resp := FOUND;

    v_max_score := v_max_score + COALESCE(v_station.max_marks, 10);
    v_topic_key := COALESCE(NULLIF(v_station.topic, ''), v_station.subject, 'General');

    IF NOT v_has_resp OR v_resp.response_payload = '{}'::jsonb THEN
      -- Check if it already has AI-graded OSCE/Viva score
      IF v_has_resp AND v_resp.grading_status IN ('ai_graded', 'educator_overridden', 'flagged_for_review') THEN
        v_score := COALESCE(v_resp.educator_override_score, v_resp.score_awarded, 0);
        v_is_correct := v_score >= (COALESCE(v_station.max_marks, 10) * 0.5);
        IF v_is_correct THEN v_correct_count := v_correct_count + 1; ELSE v_incorrect_count := v_incorrect_count + 1; END IF;
      ELSE
        v_unanswered_count := v_unanswered_count + 1;
        v_score := 0;
        v_is_correct := false;
        INSERT INTO public.clinical_station_responses (
          attempt_id, station_id, user_id, station_index, response_payload,
          is_correct, score_awarded, max_marks, grading_status, submitted_at
        ) VALUES (
          p_attempt_id, v_sid, v_attempt.user_id, v_idx, '{}'::jsonb,
          false, 0, COALESCE(v_station.max_marks, 10), 'auto_graded', now()
        )
        ON CONFLICT (attempt_id, station_id) DO UPDATE
        SET is_correct = false, score_awarded = 0, grading_status = 'auto_graded', updated_at = now();
      END IF;
    ELSIF v_resp.grading_status IN ('ai_graded', 'educator_overridden', 'flagged_for_review') THEN
      v_score := COALESCE(v_resp.educator_override_score, v_resp.score_awarded, 0);
      v_is_correct := v_score >= (COALESCE(v_station.max_marks, 10) * 0.5);
      IF v_is_correct THEN v_correct_count := v_correct_count + 1; ELSE v_incorrect_count := v_incorrect_count + 1; END IF;
    ELSE
      v_is_correct := false;
      v_score := 0;

      IF v_station.question_format IN ('mcq', 'image_id', 'clinical_interpretation') AND (v_resp.response_payload ? 'selectedIndex') THEN
        v_is_correct := (v_resp.response_payload->>'selectedIndex')::integer = (v_ak.correct_answer->>'selectedIndex')::integer;
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;

      ELSIF v_station.question_format = 'multiple_response' THEN
        SELECT COALESCE(jsonb_agg(val ORDER BY val), '[]'::jsonb) INTO v_user_arr
        FROM jsonb_array_elements_text(COALESCE(v_resp.response_payload->'selectedIndices', '[]'::jsonb)) val;
        SELECT COALESCE(jsonb_agg(val ORDER BY val), '[]'::jsonb) INTO v_exp_arr
        FROM jsonb_array_elements_text(COALESCE(v_ak.correct_answer->'selectedIndices', '[]'::jsonb)) val;
        v_is_correct := (v_user_arr = v_exp_arr AND jsonb_array_length(v_exp_arr) > 0);
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;

      ELSIF v_station.question_format = 'numerical' THEN
        BEGIN
          v_num_val := (v_resp.response_payload->>'numericValue')::numeric;
          v_target_num := (v_ak.correct_answer->>'numericValue')::numeric;
          v_tol := COALESCE((v_ak.correct_answer->>'tolerance')::numeric, 0.01);
          v_is_correct := abs(v_num_val - v_target_num) <= v_tol;
        EXCEPTION WHEN OTHERS THEN
          v_is_correct := false;
        END;
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;

      ELSIF v_station.question_format = 'matching' THEN
        IF v_ak.correct_answer ? 'pairs' AND v_resp.response_payload ? 'pairs' THEN
          v_is_correct := (v_resp.response_payload->'pairs') = (v_ak.correct_answer->'pairs');
          v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;
        END IF;

      ELSIF v_station.question_format = 'anatomy_3d_pin' THEN
        v_user_text := lower(trim(COALESCE(v_resp.response_payload->>'selectedStructureId', v_resp.response_payload->>'text', '')));
        v_expected_text := lower(trim(COALESCE(v_ak.correct_answer->>'structureId', v_ak.correct_answer->>'text', '')));
        v_aliases := COALESCE(v_ak.correct_answer->'aliases', '[]'::jsonb);
        v_is_correct := (v_user_text <> '' AND v_user_text = v_expected_text);
        IF NOT v_is_correct AND v_user_text <> '' THEN
          FOR v_alias IN SELECT jsonb_array_elements_text(v_aliases) LOOP
            IF lower(trim(v_alias)) = v_user_text THEN v_is_correct := true; EXIT; END IF;
          END LOOP;
        END IF;
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;

      ELSIF v_station.question_format IN ('single_answer', 'short_answer', 'diagram_label', 'structured') THEN
        v_user_text := lower(regexp_replace(trim(COALESCE(v_resp.response_payload->>'text', '')), '\s+', ' ', 'g'));
        v_expected_text := lower(regexp_replace(trim(COALESCE(v_ak.correct_answer->>'text', '')), '\s+', ' ', 'g'));
        v_aliases := COALESCE(v_ak.correct_answer->'aliases', '[]'::jsonb);
        v_is_correct := (v_user_text <> '' AND v_user_text = v_expected_text);
        IF NOT v_is_correct AND v_user_text <> '' THEN
          FOR v_alias IN SELECT jsonb_array_elements_text(v_aliases) LOOP
            IF lower(regexp_replace(trim(v_alias), '\s+', ' ', 'g')) = v_user_text THEN
              v_is_correct := true;
              EXIT;
            END IF;
          END LOOP;
        END IF;
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;

      ELSIF v_station.question_format = 'case_simulation' THEN
        v_user_text := lower(trim(COALESCE(v_resp.response_payload->>'selectedDiagnosis', '')));
        v_expected_text := lower(trim(COALESCE(v_ak.correct_answer->>'diagnosis', '')));
        v_is_correct := (v_user_text <> '' AND v_user_text = v_expected_text);
        v_score := CASE WHEN v_is_correct THEN COALESCE(v_station.max_marks, 10) ELSE 0 END;
      END IF;

      IF v_is_correct THEN v_correct_count := v_correct_count + 1; ELSE v_incorrect_count := v_incorrect_count + 1; END IF;

      UPDATE public.clinical_station_responses
      SET
        is_correct = v_is_correct,
        score_awarded = v_score,
        max_marks = COALESCE(v_station.max_marks, 10),
        grading_status = 'auto_graded',
        submitted_at = COALESCE(submitted_at, now()),
        updated_at = now()
      WHERE attempt_id = p_attempt_id AND station_id = v_sid;
    END IF;

    v_total_score := v_total_score + COALESCE(v_score, 0);

    v_topic_entry := COALESCE(v_topic_map->v_topic_key, jsonb_build_object('earned', 0, 'max', 0, 'correct', 0, 'total', 0));
    v_topic_map := jsonb_set(
      v_topic_map,
      ARRAY[v_topic_key],
      jsonb_build_object(
        'earned', (v_topic_entry->>'earned')::numeric + COALESCE(v_score, 0),
        'max', (v_topic_entry->>'max')::numeric + COALESCE(v_station.max_marks, 10),
        'correct', (v_topic_entry->>'correct')::integer + CASE WHEN v_is_correct THEN 1 ELSE 0 END,
        'total', (v_topic_entry->>'total')::integer + 1
      )
    );

    v_idx := v_idx + 1;
  END LOOP;

  v_pct := CASE WHEN v_max_score > 0 THEN round((v_total_score / v_max_score) * 100, 2) ELSE 0 END;
  v_time_taken := GREATEST(0, EXTRACT(EPOCH FROM (now() - v_attempt.started_at))::integer);

  UPDATE public.clinical_exam_attempts
  SET
    status = CASE WHEN now() > expires_at THEN 'expired' ELSE 'completed' END,
    submitted_at = now(),
    total_score = v_total_score,
    max_score = v_max_score,
    percentage = v_pct,
    correct_count = v_correct_count,
    incorrect_count = v_incorrect_count,
    unanswered_count = v_unanswered_count,
    time_taken_seconds = v_time_taken,
    topic_breakdown = v_topic_map,
    updated_at = now()
  WHERE id = p_attempt_id;

  IF v_attempt.room_id IS NOT NULL THEN
    UPDATE public.clinical_exam_participants
    SET
      score = v_total_score,
      percentage = v_pct,
      completed_at = now()
    WHERE room_id = v_attempt.room_id AND user_id = v_attempt.user_id;
  END IF;

  RETURN public.get_clinical_attempt_state(p_attempt_id);
END;
$$;

-- RPC 5: Student Performance Analytics
CREATE OR REPLACE FUNCTION public.get_clinical_student_analytics(p_user_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := COALESCE(p_user_id, auth.uid());
  v_stats jsonb;
  v_by_subject jsonb;
  v_by_type jsonb;
  v_recent jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF v_uid <> auth.uid() AND NOT public.is_clinical_educator(auth.uid()) THEN
    RAISE EXCEPTION 'Access denied';
  END IF;

  SELECT jsonb_build_object(
    'total_attempts', COUNT(*),
    'average_score', COALESCE(round(AVG(percentage), 1), 0),
    'best_score', COALESCE(round(MAX(percentage), 1), 0),
    'pass_rate', COALESCE(round(100.0 * COUNT(*) FILTER (WHERE percentage >= 50) / NULLIF(COUNT(*), 0), 1), 0),
    'total_time_minutes', COALESCE(round(SUM(time_taken_seconds) / 60.0, 1), 0)
  ) INTO v_stats
  FROM public.clinical_exam_attempts
  WHERE user_id = v_uid AND status IN ('completed', 'expired');

  SELECT COALESCE(jsonb_agg(row_to_json(sub)), '[]'::jsonb) INTO v_by_subject
  FROM (
    SELECT subject,
      COUNT(*) AS attempts,
      round(AVG(percentage), 1) AS avg_percentage,
      round(MAX(percentage), 1) AS best_percentage
    FROM public.clinical_exam_attempts
    WHERE user_id = v_uid AND status IN ('completed', 'expired')
    GROUP BY subject
    ORDER BY avg_percentage ASC
  ) sub;

  SELECT COALESCE(jsonb_agg(row_to_json(t)), '[]'::jsonb) INTO v_by_type
  FROM (
    SELECT exam_type,
      COUNT(*) AS attempts,
      round(AVG(percentage), 1) AS avg_percentage
    FROM public.clinical_exam_attempts
    WHERE user_id = v_uid AND status IN ('completed', 'expired')
    GROUP BY exam_type
  ) t;

  SELECT COALESCE(jsonb_agg(row_to_json(r)), '[]'::jsonb) INTO v_recent
  FROM (
    SELECT id, title, exam_type, mode, subject, topic, total_score, max_score,
           percentage, correct_count, incorrect_count, unanswered_count,
           time_taken_seconds, topic_breakdown, submitted_at, created_at
    FROM public.clinical_exam_attempts
    WHERE user_id = v_uid AND status IN ('completed', 'expired')
    ORDER BY submitted_at DESC NULLS LAST, created_at DESC
    LIMIT 20
  ) r;

  RETURN jsonb_build_object(
    'summary', v_stats,
    'by_subject', v_by_subject,
    'by_type', v_by_type,
    'recent_attempts', v_recent
  );
END;
$$;

-- RPC 6: Educator grade override with audit trail
CREATE OR REPLACE FUNCTION public.educator_override_station_grade(
  p_response_id uuid,
  p_new_score numeric,
  p_notes text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_resp public.clinical_station_responses%ROWTYPE;
  v_attempt_id uuid;
  v_total numeric(8,2);
  v_max numeric(8,2);
BEGIN
  IF NOT public.is_clinical_educator(v_uid) THEN
    RAISE EXCEPTION 'Educator or admin privileges required';
  END IF;

  SELECT * INTO v_resp FROM public.clinical_station_responses WHERE id = p_response_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Response not found';
  END IF;

  UPDATE public.clinical_station_responses
  SET
    educator_override_score = LEAST(GREATEST(p_new_score, 0), max_marks),
    educator_override_notes = p_notes,
    score_awarded = LEAST(GREATEST(p_new_score, 0), max_marks),
    grading_status = 'educator_overridden',
    overridden_by = v_uid,
    overridden_at = now(),
    updated_at = now()
  WHERE id = p_response_id
  RETURNING attempt_id INTO v_attempt_id;

  SELECT COALESCE(SUM(COALESCE(educator_override_score, score_awarded)), 0),
         COALESCE(SUM(max_marks), 0)
  INTO v_total, v_max
  FROM public.clinical_station_responses
  WHERE attempt_id = v_attempt_id;

  UPDATE public.clinical_exam_attempts
  SET
    total_score = v_total,
    max_score = v_max,
    percentage = CASE WHEN v_max > 0 THEN round((v_total / v_max) * 100, 2) ELSE 0 END,
    updated_at = now()
  WHERE id = v_attempt_id;

  INSERT INTO public.clinical_audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (v_uid, 'override_station_grade', 'clinical_station_responses', p_response_id,
    jsonb_build_object('new_score', p_new_score, 'notes', p_notes, 'attempt_id', v_attempt_id));

  RETURN jsonb_build_object('ok', true, 'attempt_id', v_attempt_id, 'new_total', v_total);
END;
$$;
